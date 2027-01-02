/**
 * Rules that are not about an order (docs/RULES.md), run by jobs/automation-wait-cron.ts every 15 minutes:
 *
 *   STOCK_LOW  a size went to its product's low point (or to zero). Read from the stock history, so it doesn't matter
 *              what moved the stock: an order, a count, a return. One run per product, naming the sizes that just ran low.
 *   LEAD_LEFT  somebody typed their number and left, and it is time to call them: the moment they show in Incomplete
 *              orders. Once per person who left.
 *
 * Both act only on what happened since the rule was last saved, and within the last day.
 */
import type { AutomationRule } from "@prisma/client";
import { CHECKOUT_LEAD_QUIET_MINUTES, formatMoney, sellsPastShelf } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getCurrency } from "../../domain/config/commerce-settings";
import { AppError } from "../../lib/app-error";
import { captureError } from "../../lib/observability/error-capture";
import { getCategoryDescendantIds } from "../categories/category.service";
import { listCheckoutLeads } from "../checkout-leads/checkout-lead.service";
import { orderSourcesFor } from "../orders/order-source";
import { actionsSchema, conditionsSchema, ruleMatches, type OrderFacts, type RuleAction, type RuleConditions } from "./automation.rules";
import { addRuleTask, ringRuleBell, type StepSubject } from "./rule-steps";
import { stockCrossings, wentLowAt, type Movement } from "./stock-crossings";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A server that was down a while catches up this far. */
const CATCH_UP_MS = DAY;
/** The most products or people one rule acts on in one sweep; the rest wait for the next. */
const SWEEP_LIMIT = 100;
/** A stock change is dated when its transaction begins, so the newest minute may still be filling in: left for the next sweep. */
const SETTLE_MS = MINUTE;

type Parsed = { rule: AutomationRule; conditions: RuleConditions; actions: RuleAction[] };

async function rulesFor(trigger: "STOCK_LOW" | "LEAD_LEFT"): Promise<Parsed[]> {
  const rules = await prisma.automationRule.findMany({ where: { enabled: true, trigger }, orderBy: { createdAt: "asc" } });
  return rules.flatMap((rule) => {
    const c = conditionsSchema.safeParse(rule.conditions);
    const a = actionsSchema.safeParse(rule.actions);
    return c.success && a.success ? [{ rule, conditions: c.data, actions: a.data }] : [];
  });
}

/** Claims (rule, event), then does the steps and writes down what each did. False when it was done before. */
async function runOn({ rule, actions }: Parsed, subject: StepSubject, eventKey: string, now: Date): Promise<boolean> {
  const claimed = await prisma.automationRun.createMany({
    data: [{ ruleId: rule.id, subjectType: subject.type, subjectId: subject.id, subjectLabel: subject.label, eventKey, outcome: "DONE", detail: [], createdAt: now }],
    skipDuplicates: true,
  });
  if (!claimed.count) return false;
  const detail: string[] = subject.note ? [subject.note.replaceAll("\n", ", ")] : [];
  let failed = 0;
  for (const action of actions) {
    try {
      if (action.type === "task") detail.push(await addRuleTask(action, rule, subject));
      else if (action.type === "alert") detail.push(await ringRuleBell(action, rule, subject));
      else throw AppError.badRequest("this step is for orders");
    } catch (err) {
      failed++;
      detail.push(`${action.type === "task" ? "Task" : action.type === "alert" ? "Alert" : "A step"} skipped: ${err instanceof AppError ? err.message : "it didn't save"}`);
      if (!(err instanceof AppError)) captureError(err, { msg: "[automation] action failed", detail: `${rule.id} ${subject.id}` });
    }
  }
  await prisma.automationRun.update({
    where: { ruleId_eventKey: { ruleId: rule.id, eventKey } },
    data: { outcome: failed === 0 ? "DONE" : failed === actions.length ? "FAILED" : "PARTLY", detail },
  });
  return true;
}

// ── Stock ──────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Size {
  productId: string;
  productName: string;
  categoryId: string;
  low: number;
  label: string;
  stock: number;
  movements: Movement[];
}

/** The sizes on sale whose stock moved since then, each with its movements up to now, newest first. */
async function movedSizes(since: Date): Promise<Size[]> {
  const movements = await prisma.stockMovement.findMany({
    where: { createdAt: { gte: since }, variant: { isActive: true, product: { status: "PUBLISHED", deletedAt: null, trackInventory: true } } },
    select: { id: true, variantId: true, change: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!movements.length) return [];
  const byVariant = new Map<string, Movement[]>();
  for (const m of movements) {
    const list = byVariant.get(m.variantId);
    if (list) list.push(m);
    else byVariant.set(m.variantId, [m]);
  }
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: [...byVariant.keys()] } },
    select: { id: true, size: true, color: true, sku: true, stock: true, product: { select: { id: true, name: true, categoryId: true, lowStockThreshold: true, trackInventory: true, fillToOrder: true, stockPolicy: true } } },
    orderBy: { sku: "asc" },
  });
  return variants
    // Filled or bought after it sells: an empty shelf is normal there.
    .filter((v) => !sellsPastShelf(v.product))
    .map((v) => ({
      productId: v.product.id,
      productName: v.product.name,
      categoryId: v.product.categoryId,
      low: v.product.lowStockThreshold,
      label: [v.size, v.color].filter(Boolean).join(", ") || v.sku,
      stock: v.stock,
      movements: byVariant.get(v.id) ?? [],
    }));
}

/** Whether a product fits the rule: its category (or one under it), and how many sold in 30 days. */
async function productFilter(c: RuleConditions, productIds: string[], now: Date): Promise<(size: Size) => boolean> {
  const categories = c.categoryId ? new Set(await getCategoryDescendantIds(c.categoryId)) : null;
  let sold: Map<string, number> | null = null;
  if (c.minSold !== undefined && productIds.length) {
    const rows = await prisma.$queryRaw<Array<{ productId: string; units: number }>>`
      SELECT v."productId" AS "productId", SUM(i."quantity")::int AS "units"
      FROM "OrderItem" i JOIN "Order" o ON o."id" = i."orderId" JOIN "ProductVariant" v ON v."id" = i."variantId"
      WHERE v."productId" = ANY(${productIds}) AND o."deletedAt" IS NULL AND o."status" <> 'CANCELLED' AND o."createdAt" >= ${new Date(now.getTime() - 30 * DAY)}
      GROUP BY v."productId"`;
    sold = new Map(rows.map((r) => [r.productId, r.units]));
  }
  return (s) => (!categories || categories.has(s.categoryId)) && (c.minSold === undefined || (sold?.get(s.productId) ?? 0) >= c.minSold);
}

const lowPoint = (c: RuleConditions, s: Size) => (c.soldOut ? 0 : s.low);
const stockLink = (productName: string) => `/admin/stock?q=${encodeURIComponent(productName)}`;

export async function sweepStockRules(now = new Date()): Promise<number> {
  const rules = await rulesFor("STOCK_LOW");
  if (!rules.length) return 0;
  const since = new Date(now.getTime() - CATCH_UP_MS);
  const upTo = new Date(now.getTime() - SETTLE_MS);
  const sizes = await movedSizes(since);
  let acted = 0;
  for (const parsed of rules) {
    const { rule, conditions } = parsed;
    const from = new Date(Math.max(since.getTime(), rule.updatedAt.getTime()));
    const ran = sizes.flatMap((s) => {
      const at = wentLowAt(s.stock, s.movements, lowPoint(conditions, s));
      return at && at.createdAt >= from && at.createdAt <= upTo ? [{ size: s, at }] : [];
    });
    if (!ran.length) continue;
    const ids = [...new Set(ran.map((r) => r.size.productId))];
    const [fits, lastRuns] = await Promise.all([
      productFilter(conditions, ids, now),
      prisma.automationRun.groupBy({ by: ["subjectId"], where: { ruleId: rule.id, subjectType: "PRODUCT", subjectId: { in: ids } }, _max: { createdAt: true } }),
    ]);
    // What an earlier sweep already told: everything up to the minute it left open.
    const toldUpTo = new Map(lastRuns.map((r) => [r.subjectId, (r._max.createdAt?.getTime() ?? 0) - SETTLE_MS]));
    const byProduct = new Map<string, typeof ran>();
    for (const r of ran) {
      if (r.at.createdAt.getTime() <= (toldUpTo.get(r.size.productId) ?? 0) || !fits(r.size)) continue;
      byProduct.set(r.size.productId, [...(byProduct.get(r.size.productId) ?? []), r]);
    }
    for (const [productId, list] of [...byProduct].slice(0, SWEEP_LIMIT)) {
      const { productName } = list[0]!.size;
      const newest = list.reduce((a, b) => (b.at.createdAt > a.at.createdAt ? b : a)).at;
      try {
        const subject: StepSubject = { type: "PRODUCT", id: productId, label: productName, link: stockLink(productName), note: list.map((r) => `${r.size.label}: ${Math.max(0, r.size.stock)} left`).join("\n") };
        if (await runOn(parsed, subject, `stock:${productId}:${newest.id}`, now)) acted++;
      } catch (err) {
        captureError(err, { msg: "[automation] stock rule failed", detail: `${rule.id} ${productId}` });
      }
    }
  }
  return acted;
}

/** How often products ran low since then: once per product and quarter hour, the way the sweep would have told it. */
export async function previewStockRule(conditions: RuleConditions, since: Date, now: Date): Promise<{ looked: number; matched: number }> {
  const sizes = await movedSizes(since);
  const fits = await productFilter(conditions, [...new Set(sizes.map((s) => s.productId))], now);
  const times = (list: Size[], low: (s: Size) => number) =>
    new Set(list.flatMap((s) => stockCrossings(s.stock, s.movements, low(s)).map((m) => `${s.productId}:${Math.floor(m.createdAt.getTime() / (15 * MINUTE))}`))).size;
  return { looked: times(sizes, (s) => lowPoint({ soldOut: conditions.soldOut }, s)), matched: times(sizes.filter(fits), (s) => lowPoint(conditions, s)) };
}

// ── People who left ────────────────────────────────────────────────────────────────────────────────────────────────

interface LeadRef {
  id: string;
  phone: string;
  sessionId: string | null;
  shippingDistrict: string | null;
  value: unknown;
  items: unknown;
  createdAt: Date;
}
const leadSelect = { id: true, phone: true, sessionId: true, shippingDistrict: true, value: true, items: true, createdAt: true } as const;

/** A lead's facts in the shape an order's conditions are read from. What a lead doesn't have stays unknown. */
async function leadFacts(leads: LeadRef[], needs: { source: boolean; history: boolean }): Promise<Map<string, OrderFacts>> {
  const [sources, orders] = await Promise.all([
    needs.source ? orderSourcesFor(leads.map((l) => ({ id: l.id, sessionId: l.sessionId, heardFrom: null, conversationId: null }))) : Promise.resolve(null),
    needs.history && leads.length
      ? prisma.order.findMany({ where: { customerPhone: { in: [...new Set(leads.map((l) => l.phone))] }, deletedAt: null }, select: { customerPhone: true, createdAt: true } })
      : Promise.resolve([]),
  ]);
  return new Map(
    leads.map((l) => {
      const src = sources?.get(l.id) ?? null;
      const items = Array.isArray(l.items) ? (l.items as Array<{ quantity?: number }>) : [];
      return [
        l.id,
        {
          total: Number(l.value),
          paymentMethod: "COD",
          via: null,
          fromAd: Boolean(src && src.via === "website" && src.paid),
          district: l.shippingDistrict ?? "",
          earlierOrders: orders.filter((o) => o.customerPhone === l.phone && o.createdAt < l.createdAt).length,
          risk: null,
          pieces: items.reduce((n, i) => n + (i.quantity ?? 0), 0),
          tagIds: [],
        } satisfies OrderFacts,
      ];
    }),
  );
}
const leadNeeds = (c: RuleConditions) => ({ source: Boolean(c.fromAd), history: Boolean(c.customer) });

export async function sweepLeadRules(now = new Date()): Promise<number> {
  const rules = await rulesFor("LEAD_LEFT");
  if (!rules.length) return 0;
  // The call list itself decides who is ready: quiet for 15 minutes, in calling hours, and no order since.
  const since = now.getTime() - CATCH_UP_MS;
  const ready = new Map(
    (await listCheckoutLeads("open", now)).flatMap((l) => {
      const at = new Date(l.nextCallAt).getTime();
      return l.attempts === 0 && at <= now.getTime() && at >= since ? [[l.id, at] as const] : [];
    }),
  );
  if (!ready.size) return 0;
  const [leads, currency] = await Promise.all([prisma.checkoutLead.findMany({ where: { id: { in: [...ready.keys()] } }, select: leadSelect, orderBy: { nextCallAt: "asc" } }), getCurrency()]);
  const facts = await leadFacts(leads, { source: rules.some((r) => leadNeeds(r.conditions).source), history: rules.some((r) => leadNeeds(r.conditions).history) });
  let acted = 0;
  for (const parsed of rules) {
    const fit = leads.filter((l) => ready.get(l.id)! >= parsed.rule.updatedAt.getTime() && ruleMatches(parsed.conditions, facts.get(l.id)!));
    const done = new Set((await prisma.automationRun.findMany({ where: { ruleId: parsed.rule.id, eventKey: { in: fit.map((l) => `lead:${l.id}`) } }, select: { subjectId: true } })).map((r) => r.subjectId));
    for (const l of fit.filter((x) => !done.has(x.id)).slice(0, SWEEP_LIMIT)) {
      try {
        // No name or phone: a lead is deleted after 30 days, what a rule did is kept.
        const subject: StepSubject = { type: "LEAD", id: l.id, label: `Incomplete order, ${formatMoney(Number(l.value), currency)}`, link: `/admin/orders/incomplete?open=${l.id}` };
        if (await runOn(parsed, subject, `lead:${l.id}`, now)) acted++;
      } catch (err) {
        captureError(err, { msg: "[automation] lead rule failed", detail: `${parsed.rule.id} ${l.id}` });
      }
    }
  }
  return acted;
}

/** People who left since then and stayed away for the quiet minutes, whatever became of them after. */
export async function previewLeadRule(conditions: RuleConditions, since: Date, now: Date): Promise<{ looked: number; matched: number }> {
  const quiet = CHECKOUT_LEAD_QUIET_MINUTES * MINUTE;
  const rows = await prisma.checkoutLead.findMany({ where: { createdAt: { gte: since } }, select: { ...leadSelect, lastActivityAt: true, closedAt: true } });
  const left = rows.filter((l) => (l.closedAt ?? now).getTime() - l.lastActivityAt.getTime() >= quiet);
  const facts = await leadFacts(left, leadNeeds(conditions));
  return { looked: left.length, matched: left.filter((l) => ruleMatches(conditions, facts.get(l.id)!)).length };
}
