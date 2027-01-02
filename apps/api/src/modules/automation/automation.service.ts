/**
 * Rules (ERP redesign 2026-12-17, blueprint §6) — store, preview and run owner-made order rules.
 *
 * How a rule runs: the order transaction records ONE outbox intent ("automation-rules") when an enabled rule could
 * apply; the outbox worker delivers it after the order commits and calls runRulesForEvent. Each rule that matches
 * writes an AutomationRun keyed (rule, event) first — a retried delivery finds it and does nothing twice — then acts.
 * Every action goes through the same service a person would use (tasks, holds, call assignment), so a rule can never do
 * more than staff can, and the order history says "Rule: <name>" for whatever it did.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { getCurrency } from "../../domain/config/commerce-settings";
import { AppError } from "../../lib/app-error";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../../domain/config/config-revisions";
import { captureError } from "../../lib/observability/error-capture";
import { getOrderRisk } from "../analytics/order-risk.service";
import { orderSourcesFor } from "../orders/order-source";
import { decideConfirmation } from "../orders/confirmation.service";
import { requestRuleSms } from "./rule-sms.service";
import { applyOwnTags, getOwnTags } from "../own-tags/own-tags.service";
import { offeredOwnTags, ruleConditionFits, ruleStepFits, ruleSubject } from "@clothing-brand/shared";
import { previewLeadRule, previewStockRule } from "./automation-sweeps.service";
import { addRuleTask, ringRuleBell, type StepSubject } from "./rule-steps";
import {
  actionsSchema,
  conditionsSchema,
  describeConditions,
  MAX_WAIT_HOURS,
  RULE_STATUSES,
  ruleMatches,
  statusStays,
  triggerNamesStatus,
  WAIT_STATUSES,
  waitsRunOut,
  type OrderFacts,
  type RuleAction,
  type RuleConditions,
  type RuleTrigger,
} from "./automation.rules";
import { CUSTOMER_PAID } from "./automation.intents";

export interface RuleInput {
  name: string;
  enabled?: boolean;
  trigger: RuleTrigger;
  statusTo?: string | null;
  /** WAITING rules only (ERP OS W7): hours in `statusTo` before the rule acts. */
  afterHours?: number | null;
  conditions: RuleConditions;
  actions: RuleAction[];
}

const ruleSelect = {
  id: true,
  name: true,
  enabled: true,
  trigger: true,
  statusTo: true,
  afterHours: true,
  conditions: true,
  actions: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, name: true } },
  _count: { select: { runs: true } },
} satisfies Prisma.AutomationRuleSelect;

/** What a rule's summary needs from the store: its currency and the names of its tags and categories. */
interface Words {
  currency: string;
  tagNames: ReadonlyMap<string, string>;
  categoryNames: ReadonlyMap<string, string>;
}
async function words(): Promise<Words> {
  const [currency, { tags }, categories] = await Promise.all([getCurrency(), getOwnTags(), prisma.category.findMany({ where: { deletedAt: null }, select: { id: true, name: true } })]);
  return { currency, tagNames: new Map(tags.map((t) => [t.id, t.name])), categoryNames: new Map(categories.map((c) => [c.id, c.name])) };
}

type RuleRow = Prisma.AutomationRuleGetPayload<{ select: typeof ruleSelect }>;

function view(r: RuleRow, { currency, tagNames, categoryNames }: Words) {
  const conditions = conditionsSchema.safeParse(r.conditions);
  return {
    id: r.id,
    name: r.name,
    enabled: r.enabled,
    trigger: r.trigger as RuleTrigger,
    statusTo: r.statusTo,
    afterHours: r.afterHours,
    conditions: conditions.success ? conditions.data : {},
    actions: r.actions as RuleAction[],
    summary: conditions.success ? describeConditions(conditions.data, currency, tagNames, categoryNames, r.trigger as RuleTrigger) : "every order",
    runCount: r._count.runs,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
export type RuleView = ReturnType<typeof view>;

function checkInput(input: RuleInput) {
  if (input.trigger === "STATUS" && !input.statusTo) throw AppError.badRequest("Choose which status the rule waits for");
  if (input.trigger === "STATUS" && !(RULE_STATUSES as readonly string[]).includes(input.statusTo!)) throw AppError.badRequest("A status rule can't wait for that status");
  if (!triggerNamesStatus(input.trigger) && input.statusTo) throw AppError.badRequest("This rule doesn't wait for a status");
  if (input.trigger === "WAITING") {
    if (!input.statusTo || !(WAIT_STATUSES as readonly string[]).includes(input.statusTo)) throw AppError.badRequest("Choose which status the order is waiting in");
    if (!Number.isInteger(input.afterHours) || input.afterHours! < 1 || input.afterHours! > MAX_WAIT_HOURS) {
      throw AppError.badRequest(`Choose how many hours, from 1 to ${MAX_WAIT_HOURS}`);
    }
  } else if (input.afterHours != null) {
    throw AppError.badRequest("Only a waiting rule has hours");
  }
  const conditions = conditionsSchema.parse(input.conditions);
  const actions = actionsSchema.parse(input.actions);
  if (Object.keys(conditions).some((k) => !ruleConditionFits(input.trigger, k))) throw AppError.badRequest("A condition in this rule doesn't fit when it runs");
  if (actions.some((a) => !ruleStepFits(input.trigger, a.type))) throw AppError.badRequest("A step in this rule doesn't fit when it runs");
  // Who calls and a follow-up hold only make sense while the order is still waiting for its call.
  const forUnconfirmed = input.trigger === "PLACED" || (input.trigger === "WAITING" && input.statusTo === "PENDING");
  if (!forUnconfirmed && actions.some((a) => a.type === "assign_calls" || a.type === "hold")) {
    throw AppError.badRequest("Who calls and a follow-up hold are for orders not confirmed yet only");
  }
  return { conditions, actions };
}

async function checkPeople(actions: RuleAction[]) {
  const ids = actions.flatMap((a) => (a.type === "task" && a.assigneeId ? [a.assigneeId] : a.type === "assign_calls" ? [a.adminId] : []));
  if (!ids.length) return;
  const found = await prisma.adminUser.count({ where: { id: { in: ids }, isActive: true } });
  if (found !== new Set(ids).size) throw AppError.badRequest("A person in this rule isn't an active admin");
}

/** The tags and the category a rule names are ones the store has; a tag it puts on must still be offered there. */
async function checkNames(conditions: RuleConditions, actions: RuleAction[]) {
  if (conditions.categoryId && !(await prisma.category.count({ where: { id: conditions.categoryId, deletedAt: null } }))) throw AppError.badRequest("The category in this rule is gone");
  const puts = actions.flatMap((a) => (a.type === "tag" ? [a] : []));
  if (!puts.length && !conditions.tagId) return;
  const { tags } = await getOwnTags();
  if (conditions.tagId && !tags.some((t) => t.id === conditions.tagId)) throw AppError.badRequest("The tag in this rule is gone");
  for (const a of puts) {
    if (!offeredOwnTags(tags, a.on === "order" ? "orders" : "customers").some((t) => t.id === a.tagId)) {
      throw AppError.badRequest(`A tag in this rule can't be put on ${a.on === "order" ? "orders" : "customers"} any more`);
    }
  }
}

export async function listRules(): Promise<RuleView[]> {
  const rows = await prisma.automationRule.findMany({ select: ruleSelect, orderBy: [{ enabled: "desc" }, { createdAt: "asc" }] });
  const w = await words();
  return rows.map((r) => view(r, w));
}

/** The rule fields the change history tracks (ERP OS W2) and a put-back restores. */
const RULE_HISTORY_FIELDS = ["name", "enabled", "trigger", "statusTo", "afterHours", "conditions", "actions"] as const;
type RuleActor = { adminId: string | null; restoredFromId?: string | null };
function ruleSnapshot(r: { name: string; enabled: boolean; trigger: string; statusTo: string | null; afterHours: number | null; conditions: unknown; actions: unknown } | null) {
  return r ? { name: r.name, enabled: r.enabled, trigger: r.trigger, statusTo: r.statusTo, afterHours: r.afterHours, conditions: r.conditions, actions: r.actions } : {};
}
async function recordRuleChange(tx: Prisma.TransactionClient, ruleId: string, before: Parameters<typeof ruleSnapshot>[0], after: Parameters<typeof ruleSnapshot>[0], actor: RuleActor) {
  await recordConfigRevision(tx, { scope: "automation-rules", entityId: ruleId, changes: diffConfig(ruleSnapshot(before), ruleSnapshot(after), RULE_HISTORY_FIELDS), adminId: actor.adminId, restoredFromId: actor.restoredFromId ?? null });
}

export async function createRule(input: RuleInput, adminId: string, restoredFromId: string | null = null): Promise<RuleView> {
  const { conditions, actions } = checkInput(input);
  await checkPeople(actions);
  await checkNames(conditions, actions);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.automationRule.create({
      data: {
        name: input.name.trim(),
        enabled: input.enabled ?? true,
        trigger: input.trigger,
        statusTo: triggerNamesStatus(input.trigger) ? input.statusTo! : null,
        afterHours: input.trigger === "WAITING" ? input.afterHours! : null,
        conditions: conditions as Prisma.InputJsonValue,
        actions: actions as Prisma.InputJsonValue,
        createdById: adminId,
      },
      select: ruleSelect,
    });
    await recordRuleChange(tx, created.id, null, created, { adminId, restoredFromId });
    return created;
  });
  return view(row, await words());
}

export async function updateRule(id: string, input: Partial<RuleInput>, actor: RuleActor = { adminId: null }): Promise<RuleView> {
  const existing = await prisma.automationRule.findUnique({ where: { id }, select: ruleSelect });
  if (!existing) throw AppError.notFound("Rule not found");
  const current = view(existing, await words());
  const merged: RuleInput = {
    name: input.name ?? current.name,
    enabled: input.enabled ?? current.enabled,
    trigger: input.trigger ?? current.trigger,
    statusTo: input.trigger !== undefined || input.statusTo !== undefined ? (input.statusTo ?? null) : current.statusTo,
    afterHours: input.afterHours !== undefined ? input.afterHours : input.trigger !== undefined && input.trigger !== "WAITING" ? null : current.afterHours,
    conditions: input.conditions ?? current.conditions,
    actions: input.actions ?? current.actions,
  };
  const { conditions, actions } = checkInput(merged);
  if (input.actions) await checkPeople(actions);
  if (input.actions || input.conditions) await checkNames(input.conditions ? conditions : {}, input.actions ? actions : []);
  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.automationRule.update({
      where: { id },
      data: {
        name: merged.name.trim(),
        enabled: merged.enabled,
        trigger: merged.trigger,
        statusTo: triggerNamesStatus(merged.trigger) ? merged.statusTo : null,
        afterHours: merged.trigger === "WAITING" ? (merged.afterHours ?? null) : null,
        conditions: conditions as Prisma.InputJsonValue,
        actions: actions as Prisma.InputJsonValue,
      },
      select: ruleSelect,
    });
    await recordRuleChange(tx, id, existing, updated, actor);
    return updated;
  });
  return view(row, await words());
}

export async function deleteRule(id: string, actor: RuleActor = { adminId: null }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.automationRule.findUnique({ where: { id }, select: ruleSelect });
    if (!existing) throw AppError.notFound("Rule not found");
    await tx.automationRule.delete({ where: { id } });
    await recordRuleChange(tx, id, existing, null, actor);
  });
}

/**
 * Puts back what one rule change replaced, through the normal checks. A removed rule comes back as a new rule (its
 * run log stays with the old one); undoing a rule's creation isn't a put-back — remove or switch off the rule instead.
 */
export async function restoreRuleRevision(revisionId: string, adminId: string): Promise<RuleView> {
  const revision = await getConfigRevision(revisionId);
  if (!revision || revision.scope !== "automation-rules") throw AppError.notFound("Change not found");
  if (revision.changes.every((c) => c.before === null)) throw new AppError(409, "This change added the rule. To undo it, switch the rule off or remove it.", { code: "NOTHING_TO_RESTORE" });
  const before = Object.fromEntries(revision.changes.map((c) => [c.field, c.before])) as Partial<RuleInput>;
  const exists = await prisma.automationRule.findUnique({ where: { id: revision.entityId }, select: { id: true, statusTo: true, afterHours: true } });
  if (exists) {
    const input: Partial<RuleInput> = { ...before };
    // statusTo and afterHours are kept only with their trigger. One the change left alone was the same before and
    // after it, so a put-back of the trigger keeps it as it is — unless the old trigger has no use for it.
    if ("trigger" in before && !("statusTo" in before)) input.statusTo = before.trigger && triggerNamesStatus(before.trigger) ? exists.statusTo : null;
    if ("trigger" in before && !("afterHours" in before)) input.afterHours = before.trigger === "WAITING" ? exists.afterHours : null;
    return updateRule(exists.id, input, { adminId, restoredFromId: revisionId });
  }
  return createRule(before as RuleInput, adminId, revisionId);
}

export async function listRuns(opts: { ruleId?: string; orderId?: string; take?: number } = {}) {
  return prisma.automationRun.findMany({
    where: { ruleId: opts.ruleId, orderId: opts.orderId },
    orderBy: { createdAt: "desc" },
    take: Math.min(opts.take ?? 50, 200),
    select: { id: true, ruleId: true, orderId: true, orderNumber: true, subjectType: true, subjectId: true, subjectLabel: true, outcome: true, detail: true, createdAt: true, rule: { select: { name: true } } },
  });
}

// ── Facts ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const factSelect = {
  id: true,
  orderNumber: true,
  status: true,
  total: true,
  paymentMethod: true,
  shippingDistrict: true,
  customerPhone: true,
  createdAt: true,
  sessionId: true,
  heardFrom: true,
  conversationId: true,
  deletedAt: true,
} satisfies Prisma.OrderSelect;
type FactRow = Prisma.OrderGetPayload<{ select: typeof factSelect }>;

interface FactNeeds {
  risk: boolean;
  source: boolean;
  history: boolean;
  pieces: boolean;
  tags: boolean;
}

/** The facts of many orders in a few batched reads (the preview looks at a month of orders). */
async function factsFor(orders: FactRow[], needs: FactNeeds): Promise<Map<string, OrderFacts>> {
  const out = new Map<string, OrderFacts>();
  if (!orders.length) return out;
  const ids = orders.map((o) => o.id);
  const [sources, risks, earlier, pieces, tags] = await Promise.all([
    needs.source ? orderSourcesFor(orders) : Promise.resolve(null),
    needs.risk ? riskFor(ids) : Promise.resolve(null),
    needs.history ? earlierOrderCounts(orders) : Promise.resolve(null),
    needs.pieces ? prisma.orderItem.groupBy({ by: ["orderId"], where: { orderId: { in: ids } }, _sum: { quantity: true } }) : Promise.resolve([]),
    needs.tags ? prisma.orderOwnTag.findMany({ where: { orderId: { in: ids } }, select: { orderId: true, tagId: true } }) : Promise.resolve([]),
  ]);
  const piecesOf = new Map(pieces.map((p) => [p.orderId, p._sum.quantity ?? 0]));
  const tagsOf = new Map<string, string[]>();
  for (const t of tags) tagsOf.set(t.orderId, [...(tagsOf.get(t.orderId) ?? []), t.tagId]);
  for (const o of orders) {
    const src = sources?.get(o.id) ?? null;
    out.set(o.id, {
      total: Number(o.total),
      paymentMethod: o.paymentMethod,
      via: src?.via ?? null,
      fromAd: Boolean(src && src.via === "website" && src.paid),
      district: o.shippingDistrict,
      earlierOrders: earlier?.get(o.id) ?? 0,
      risk: risks?.[o.id]?.level ?? null,
      pieces: piecesOf.get(o.id) ?? 0,
      tagIds: tagsOf.get(o.id) ?? [],
    });
  }
  return out;
}

async function riskFor(ids: string[]) {
  const out: Awaited<ReturnType<typeof getOrderRisk>> = {};
  for (let i = 0; i < ids.length; i += 100) Object.assign(out, await getOrderRisk(ids.slice(i, i + 100)));
  return out;
}

/** Orders the same phone placed before this one (deleted ones aside). */
async function earlierOrderCounts(orders: FactRow[]): Promise<Map<string, number>> {
  const phones = [...new Set(orders.map((o) => o.customerPhone))];
  const rows = await prisma.order.findMany({ where: { customerPhone: { in: phones }, deletedAt: null }, select: { customerPhone: true, createdAt: true } });
  const byPhone = new Map<string, Date[]>();
  for (const r of rows) byPhone.set(r.customerPhone, [...(byPhone.get(r.customerPhone) ?? []), r.createdAt]);
  return new Map(orders.map((o) => [o.id, (byPhone.get(o.customerPhone) ?? []).filter((d) => d < o.createdAt).length]));
}

const needsOf = (c: RuleConditions): FactNeeds => ({ risk: Boolean(c.risk), source: Boolean(c.via || c.fromAd), history: Boolean(c.customer), pieces: c.minPieces !== undefined, tags: Boolean(c.tagId) });

/** How the rule would have fired over the last 30 days — shown before saving, so a rule that matches everything (or
 * nothing) is seen before it runs. */
export async function previewRule(input: { trigger: RuleTrigger; statusTo?: string | null; afterHours?: number | null; conditions: RuleConditions }) {
  const conditions = conditionsSchema.parse(input.conditions);
  const since = new Date(Date.now() - 30 * 86_400_000);
  if (input.trigger === "WAITING") return previewWaitingRule({ statusTo: input.statusTo ?? "", afterHours: input.afterHours ?? 0, conditions }, since);
  const subject = ruleSubject(input.trigger);
  if (subject !== "ORDER") {
    const counted = await (subject === "PRODUCT" ? previewStockRule : previewLeadRule)(conditions, since, new Date());
    return { ...counted, examples: [], summary: await describe(conditions, input.trigger) };
  }
  const orders = await prisma.order.findMany({
    where: { deletedAt: null, ...(await happenedSince(input.trigger, input.statusTo ?? null, since)) },
    select: factSelect,
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
  const facts = await factsFor(orders, needsOf(conditions));
  const matched = orders.filter((o) => ruleMatches(conditions, facts.get(o.id)!));
  return {
    looked: orders.length,
    matched: matched.length,
    examples: matched.slice(0, 5).map((o) => ({ id: o.id, orderNumber: o.orderNumber, total: Number(o.total) })),
    summary: await describe(conditions),
  };
}

const describe = async (c: RuleConditions, trigger: RuleTrigger = "PLACED") => {
  const w = await words();
  return describeConditions(c, w.currency, w.tagNames, w.categoryNames, trigger);
};

/** The orders whose event the rule waits for happened since then. */
async function happenedSince(trigger: RuleTrigger, statusTo: string | null, since: Date): Promise<Prisma.OrderWhereInput> {
  if (trigger === "STATUS" && statusTo) return { statusHistory: { some: { status: statusTo as never, createdAt: { gte: since } } } };
  if (trigger === "PAID") return { payments: { some: { ...CUSTOMER_PAID, createdAt: { gte: since } } } };
  if (trigger === "RETURN_ASKED") {
    const rows = await prisma.returnRequest.findMany({ where: { createdAt: { gte: since } }, select: { orderId: true, createdAt: true, reviewedAt: true } });
    // One that staff made is approved the moment it is made; one a customer asked for waits for somebody.
    return { id: { in: rows.filter((r) => !r.reviewedAt || r.reviewedAt.getTime() - r.createdAt.getTime() > 1000).map((r) => r.orderId) } };
  }
  return { createdAt: { gte: since } };
}

/** A waiting rule's preview: orders whose wait in the status ran out during the last 30 days. Orders placed a little
 * earlier are looked at too, so a long wait that ran out in the window still counts. */
async function previewWaitingRule(input: { statusTo: string; afterHours: number; conditions: RuleConditions }, since: Date) {
  if (!(WAIT_STATUSES as readonly string[]).includes(input.statusTo) || !Number.isInteger(input.afterHours) || input.afterHours < 1 || input.afterHours > MAX_WAIT_HOURS) {
    throw AppError.badRequest("Choose the status and how many hours");
  }
  const now = new Date();
  const orders = await prisma.order.findMany({
    where: { deletedAt: null, createdAt: { gte: new Date(since.getTime() - (MAX_WAIT_HOURS + 24) * 3_600_000) } },
    select: { ...factSelect, statusHistory: { select: { status: true, createdAt: true } } },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
  const waited = orders.filter((o) => waitsRunOut(statusStays(o.statusHistory, o), input.statusTo, input.afterHours, { from: since, to: now }).length > 0);
  const facts = await factsFor(waited, needsOf(input.conditions));
  const matched = waited.filter((o) => ruleMatches(input.conditions, facts.get(o.id)!));
  return {
    looked: waited.length,
    matched: matched.length,
    examples: matched.slice(0, 5).map((o) => ({ id: o.id, orderNumber: o.orderNumber, total: Number(o.total) })),
    summary: await describe(input.conditions),
  };
}

// ── Running ────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function runRulesForEvent(event: { orderId: string; trigger: RuleTrigger; statusTo: string | null; eventKey: string; ruleId?: string }): Promise<"sent" | "skipped"> {
  // A waiting rule runs alone, for its own wait (the sweep below names it); an order event runs every rule waiting for it.
  if (event.trigger === "WAITING" && !event.ruleId) return "skipped";
  const rules = await prisma.automationRule.findMany({
    where: { enabled: true, trigger: event.trigger, ...(triggerNamesStatus(event.trigger) ? { statusTo: event.statusTo } : {}), ...(event.ruleId ? { id: event.ruleId } : {}) },
    orderBy: { createdAt: "asc" },
  });
  if (!rules.length) return "skipped";
  const order = await prisma.order.findUnique({ where: { id: event.orderId }, select: factSelect });
  if (!order || order.deletedAt) return "skipped";

  const parsed = rules.flatMap((r) => {
    const c = conditionsSchema.safeParse(r.conditions);
    const a = actionsSchema.safeParse(r.actions);
    return c.success && a.success ? [{ rule: r, conditions: c.data, actions: a.data }] : [];
  });
  const needs = parsed.reduce((n, p) => {
    const x = needsOf(p.conditions);
    return { risk: n.risk || x.risk, source: n.source || x.source, history: n.history || x.history, pieces: n.pieces || x.pieces, tags: n.tags || x.tags };
  }, { risk: false, source: false, history: false, pieces: false, tags: false });
  const facts = (await factsFor([order], needs)).get(order.id)!;

  let acted = false;
  for (const { rule, conditions, actions } of parsed) {
    if (!ruleMatches(conditions, facts)) continue;
    // Claim (rule, event) first: a repeat delivery finds the row and stops here.
    const claimed = await prisma.automationRun.createMany({
      data: [{ ruleId: rule.id, orderId: order.id, orderNumber: order.orderNumber, eventKey: event.eventKey, outcome: "DONE", detail: [] }],
      skipDuplicates: true,
    });
    if (!claimed.count) continue;
    acted = true;
    const detail: string[] = [];
    let failed = 0;
    for (const action of actions) {
      try {
        detail.push(await perform(action, rule, order, event.eventKey));
      } catch (err) {
        failed++;
        detail.push(`${actionName(action)} skipped: ${err instanceof AppError ? err.message : "it didn't save"}`);
        if (!(err instanceof AppError)) captureError(err, { msg: "[automation] action failed", detail: `${rule.id} ${order.id}` });
      }
    }
    await prisma.automationRun.update({
      where: { ruleId_eventKey: { ruleId: rule.id, eventKey: event.eventKey } },
      data: { outcome: failed === 0 ? "DONE" : failed === actions.length ? "FAILED" : "PARTLY", detail },
    });
  }
  return acted ? "sent" : "skipped";
}

/** The most orders one waiting rule acts on in one sweep; the rest wait for the next sweep, 15 minutes later. */
const WAIT_SWEEP_LIMIT = 100;
/** How far back a sweep picks up a wait that ran out: a day, so a server that was down a while catches up, but a rule
 * switched on today doesn't act on every order that ever sat too long. */
const WAIT_CATCH_UP_MS = 24 * 3_600_000;

/**
 * Waiting rules (ERP OS W7), run by jobs/automation-wait-cron.ts every 15 minutes: for each enabled rule, the orders
 * still in its status whose wait ran out since the rule was last saved (and within the last day). The run is keyed by
 * the order and when it entered the status, so each wait acts once — and again only if the order leaves and comes back.
 */
export async function sweepWaitingRules(now = new Date()): Promise<{ rules: number; acted: number }> {
  const rules = await prisma.automationRule.findMany({ where: { enabled: true, trigger: "WAITING" }, select: { id: true, statusTo: true, afterHours: true, updatedAt: true } });
  let acted = 0;
  for (const rule of rules) {
    if (!rule.statusTo || !(WAIT_STATUSES as readonly string[]).includes(rule.statusTo) || !rule.afterHours) continue;
    const waitMs = rule.afterHours * 3_600_000;
    const from = new Date(Math.max(now.getTime() - WAIT_CATCH_UP_MS, rule.updatedAt.getTime()));
    // Entered = the first history row in the current status after the last row in any other status (repeats such as a
    // note or a follow-up hold don't restart the clock). Never in another status = in this one since it was placed.
    const due = await prisma.$queryRaw<{ id: string; entered: Date }[]>`
      SELECT o."id",
        CASE WHEN lo."t" IS NULL THEN o."createdAt"
          ELSE COALESCE((SELECT MIN(h."createdAt") FROM "OrderStatusHistory" h WHERE h."orderId" = o."id" AND h."status" = o."status" AND h."createdAt" > lo."t"), lo."t")
        END AS "entered"
      FROM "Order" o
      LEFT JOIN LATERAL (SELECT MAX(x."createdAt") AS "t" FROM "OrderStatusHistory" x WHERE x."orderId" = o."id" AND x."status" <> o."status") lo ON true
      WHERE o."status" = ${rule.statusTo}::"OrderStatus" AND o."deletedAt" IS NULL
        AND o."createdAt" <= ${new Date(now.getTime() - waitMs)}
    `;
    const ripe = due
      .filter((d) => {
        const at = d.entered.getTime() + waitMs;
        return at <= now.getTime() && at >= from.getTime();
      })
      .slice(0, WAIT_SWEEP_LIMIT);
    for (const d of ripe) {
      try {
        const r = await runRulesForEvent({ orderId: d.id, trigger: "WAITING", statusTo: rule.statusTo, ruleId: rule.id, eventKey: `wait:${d.id}:${d.entered.getTime()}` });
        if (r === "sent") acted++;
      } catch (err) {
        captureError(err, { msg: "[automation] waiting rule failed", detail: `${rule.id} ${d.id}` });
      }
    }
  }
  return { rules: rules.length, acted };
}

function actionName(a: RuleAction): string {
  return { task: "Task", assign_calls: "Who calls", hold: "Hold", note: "Note", tag: "Tag", sms: "SMS", alert: "Alert" }[a.type];
}

async function perform(action: RuleAction, rule: { id: string; name: string; createdById: string }, order: FactRow, eventKey: string): Promise<string> {
  const by = `Rule: ${rule.name}`;
  const subject: StepSubject = { type: "ORDER", id: order.id, label: order.orderNumber, link: `/admin/orders/${order.id}` };
  switch (action.type) {
    case "task":
      return addRuleTask(action, rule, subject);
    case "assign_calls": {
      const fresh = await prisma.order.findUnique({ where: { id: order.id }, select: { status: true } });
      if (fresh?.status !== "PENDING") throw AppError.badRequest(`the order is ${fresh?.status.toLowerCase() ?? "gone"}`);
      await decideConfirmation(order.id, rule.createdById, { action: "assign", assigneeId: action.adminId }, { canDecideEscalations: false });
      const who = await prisma.adminUser.findUnique({ where: { id: action.adminId }, select: { name: true } });
      return `Calls assigned to ${who?.name ?? "a teammate"}`;
    }
    case "hold": {
      // A follow-up time on a still-pending order, like a person's Hold — but no call happened, so unlike the call
      // screen's Hold it adds no call attempt to the order's confirmation history.
      const fresh = await prisma.order.findUnique({ where: { id: order.id }, select: { status: true } });
      if (fresh?.status !== "PENDING") throw AppError.badRequest(`the order is ${fresh?.status.toLowerCase() ?? "gone"}`);
      const followUpAt = new Date(Date.now() + action.hours * 3_600_000);
      await prisma.order.update({
        where: { id: order.id },
        data: { followUpAt, statusHistory: { create: { status: "PENDING", note: [`${by} — on hold for ${action.hours} h`, action.note].filter(Boolean).join(": "), changedByAdminId: null } } },
      });
      return `On hold for ${action.hours} h`;
    }
    case "note": {
      const fresh = await prisma.order.findUnique({ where: { id: order.id }, select: { status: true } });
      if (!fresh) throw AppError.badRequest("the order is gone");
      await prisma.orderStatusHistory.create({ data: { orderId: order.id, status: fresh.status, note: `${by} — ${action.text}`, changedByAdminId: null } });
      return `Note: ${action.text}`;
    }
    case "tag": {
      const tag = (await getOwnTags()).tags.find((t) => t.id === action.tagId);
      if (action.on === "order") {
        await applyOwnTags("orders", { ids: [order.id], add: [action.tagId], remove: [] }, rule.createdById);
        return `Tagged the order ${tag?.name ?? ""}`.trim();
      }
      const customerId = (await prisma.order.findUnique({ where: { id: order.id }, select: { customerId: true } }))?.customerId;
      if (!customerId) throw AppError.badRequest("the order isn't linked to a customer");
      await applyOwnTags("customers", { ids: [customerId], add: [action.tagId], remove: [] }, rule.createdById);
      return `Tagged the customer ${tag?.name ?? ""}`.trim();
    }
    case "sms":
      return requestRuleSms({ order, text: action.text, key: `${rule.id}:${eventKey}` });
    case "alert":
      return ringRuleBell(action, rule, subject);
  }
}
