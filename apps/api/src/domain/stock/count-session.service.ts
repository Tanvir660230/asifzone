/**
 * Stock count sessions (owner 2026-12-02): a count done over time on a phone. Taps (+1, −1, a typed number) are applied
 * once each by their client id, so a phone that lost the network resends its queue and two people on one item add up. The
 * session stays a DRAFT — anyone may continue or correct it — until the owner or a manager makes it FINAL, which books the
 * differences through the stock hub count (count.service recordCounts: reasons, the loss approval over the limit, the
 * books). Nothing about stock or money changes before that.
 *
 * Time: a line remembers what should have been on the shelf when it was counted (expectedAtCount). At the final, what
 * moved since (a parcel handed to the courier, a return received, goods bought) is carried over to the count, so a draft
 * left open for hours shows the true difference — never a sale as a loss.
 *
 * Blind: staff without inventory.count_finalize never receive what the books expect, so they count what they see.
 */
import type { Prisma } from "@prisma/client";
import {
  CYCLE_CLASS_DAYS,
  CYCLE_DAILY_MAX,
  type CountLineUpdateInput,
  type CountOpsInput,
  type CountSessionKind,
  type CountSessionLineView,
  type CountSessionResultLine,
  type CountSessionStatus,
  type CountSessionSummary,
  type CountSessionView,
  type CreateCountSessionInput,
  type CycleClass,
  type CycleSuggestion,
  type Permission,
  type StockCountReason,
} from "@clothing-brand/shared";
import { prisma, type Db } from "../../config/prisma";
import { can } from "../auth/authorization";
import type { FinanceActor } from "../finance/finance-audit";
import { businessToday, getFinanceContext } from "../finance/finance-context";
import { financeError } from "../finance/finance-values";
import { expectedOnShelf, recordCounts, reservedNotDispatched } from "./count.service";
import { unitOf, variantLabel } from "./hub-entry";
import { imagesFor } from "./stock-images";

export interface CountViewer {
  adminId: string;
  permissions: readonly Permission[];
}

const seesExpected = (viewer: CountViewer, blind: boolean) => !blind || can(viewer, "inventory.count_finalize");
const stepOf = (unit: string) => (/^(ml|g|gm|gram|grams)$/i.test(unit) ? 10 : 1);
const LINES_PER_FINAL = 500;

/** Items a count may include: stock-tracked, not deleted. */
const countableWhere: Prisma.ProductVariantWhereInput = { product: { deletedAt: null, trackInventory: true } };

async function expectedNow(db: Db, variantIds: string[]): Promise<Map<string, { expected: number; reserved: number; stock: number }>> {
  const [variants, reserved] = await Promise.all([
    db.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, stock: true } }),
    reservedNotDispatched(db, variantIds),
  ]);
  return new Map(variants.map((v) => {
    const r = reserved.get(v.id) ?? 0;
    return [v.id, { expected: expectedOnShelf(v.stock, r), reserved: r, stock: v.stock }];
  }));
}

function dateName(prefix: string, timeZone: string): string {
  const d = new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short" }).format(new Date());
  return `${prefix} · ${d}`;
}

// ── Creating ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function createCountSession(input: CreateCountSessionInput, actor: FinanceActor & { type: "ADMIN" }): Promise<{ id: string }> {
  const { business } = await getFinanceContext();
  let variantIds: string[];
  if (input.kind === "FULL") {
    variantIds = (await prisma.productVariant.findMany({ where: { ...countableWhere, OR: [{ isActive: true }, { stock: { not: 0 } }] }, select: { id: true } })).map((v) => v.id);
  } else if (input.kind === "CYCLE") {
    variantIds = (await cycleSuggestions()).slice(0, CYCLE_DAILY_MAX).map((s) => s.variantId);
  } else {
    const fromProducts = input.productIds?.length
      ? (await prisma.productVariant.findMany({ where: { productId: { in: input.productIds }, isActive: true, ...countableWhere }, select: { id: true } })).map((v) => v.id)
      : [];
    variantIds = [...new Set([...(input.variantIds ?? []), ...fromProducts])];
  }
  const valid = await prisma.productVariant.findMany({ where: { id: { in: variantIds }, ...countableWhere }, select: { id: true } });
  if (valid.length === 0) throw financeError(400, "COUNT_SESSION_EMPTY", input.kind === "CYCLE" ? "Nothing is due for a count today" : "None of these items is stock-tracked");
  const kindWord = input.kind === "FULL" ? "Full count" : input.kind === "CYCLE" ? "Cycle count" : "Count";
  const session = await prisma.stockCountSession.create({
    data: {
      name: input.name?.trim() || dateName(kindWord, business.timezone),
      kind: input.kind,
      blind: input.blind ?? true,
      createdById: actor.adminId,
      lines: { createMany: { data: valid.map((v) => ({ variantId: v.id })) } },
    },
    select: { id: true },
  });
  return session;
}

/** Re-count the items of a final session: a new draft, each line showing what the final booked. */
export async function correctCountSession(id: string, actor: FinanceActor & { type: "ADMIN" }): Promise<{ id: string }> {
  const original = await prisma.stockCountSession.findUnique({ where: { id }, include: { lines: { select: { variantId: true } } } });
  if (!original) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  if (original.status !== "FINAL") throw financeError(409, "COUNT_SESSION_NOT_FINAL", "Only a final count is corrected — a draft is edited directly");
  return prisma.stockCountSession.create({
    data: {
      name: `Correction · ${original.name}`.slice(0, 80),
      kind: "CORRECTION",
      blind: original.blind,
      correctsId: original.id,
      createdById: actor.adminId,
      lines: { createMany: { data: original.lines.map((l) => ({ variantId: l.variantId })) } },
    },
    select: { id: true },
  });
}

async function draft(id: string) {
  const s = await prisma.stockCountSession.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!s) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  if (s.status !== "DRAFT") throw financeError(409, "COUNT_SESSION_CLOSED", s.status === "FINAL" ? "This count is final — start a correction to change it" : "This count was cancelled");
  return s;
}

export async function addCountLines(id: string, input: { variantIds?: string[]; productIds?: string[] }): Promise<void> {
  await draft(id);
  const valid = await prisma.productVariant.findMany({
    where: {
      ...countableWhere,
      OR: [{ id: { in: input.variantIds ?? [] } }, { productId: { in: input.productIds ?? [] }, isActive: true }],
    },
    select: { id: true },
  });
  await prisma.stockCountSessionLine.createMany({ data: valid.map((v) => ({ sessionId: id, variantId: v.id })), skipDuplicates: true });
}

/** Take an item off the sheet — only while nobody has counted it. */
export async function removeCountLine(id: string, variantId: string): Promise<void> {
  await draft(id);
  const { count } = await prisma.stockCountSessionLine.deleteMany({ where: { sessionId: id, variantId, counted: false } });
  if (!count) throw financeError(409, "COUNT_LINE_COUNTED", "This item is already counted — set it to 0 instead");
}

export async function addUnknownItem(id: string, note: string, actor: { adminId: string }): Promise<void> {
  await draft(id);
  const s = await prisma.stockCountSession.findUniqueOrThrow({ where: { id }, select: { unknownItems: true } });
  const items = (Array.isArray(s.unknownItems) ? s.unknownItems : []) as Array<{ note: string; at: string; by: string | null }>;
  items.push({ note, at: new Date().toISOString(), by: actor.adminId });
  await prisma.stockCountSession.update({ where: { id }, data: { unknownItems: items as never } });
}

export async function renameCountSession(id: string, name: string): Promise<void> {
  await draft(id);
  await prisma.stockCountSession.update({ where: { id }, data: { name } });
}

export async function cancelCountSession(id: string): Promise<void> {
  await draft(id);
  await prisma.stockCountSession.update({ where: { id }, data: { status: "CANCELLED" } });
}

// ── Counting ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Applies taps in order, each once (by its id). A tap on an item not yet on the sheet adds it (scanning a sticker of
 * something outside the plan). A line's expected-at-count is taken at the tap, under the line's lock.
 */
export async function applyCountOps(
  id: string,
  input: CountOpsInput,
  actor: { adminId: string },
): Promise<{ applied: number; skipped: number; lines: Array<{ variantId: string; good: number; damaged: number; counted: boolean }> }> {
  await draft(id);
  let applied = 0;
  let skipped = 0;
  for (const op of input.ops) {
    const done = await prisma.$transaction(async (tx) => {
      const seen = await tx.stockCountOp.findUnique({ where: { id: op.id }, select: { id: true } });
      if (seen) return false;
      const variant = await tx.productVariant.findFirst({ where: { id: op.variantId, ...countableWhere }, select: { id: true } });
      if (!variant) throw financeError(400, "COUNT_ITEM_NOT_TRACKED", "This item isn't stock-tracked");
      await tx.stockCountSessionLine.upsert({ where: { sessionId_variantId: { sessionId: id, variantId: op.variantId } }, create: { sessionId: id, variantId: op.variantId }, update: {} });
      // Serialise taps on one line (two phones at once).
      const [line] = await tx.$queryRaw<Array<{ good: number; damaged: number; countedByIds: string[] }>>`
        SELECT "good", "damaged", "countedByIds" FROM "StockCountSessionLine" WHERE "sessionId" = ${id} AND "variantId" = ${op.variantId} FOR UPDATE`;
      const field = op.field ?? "good";
      const current = field === "good" ? line!.good : line!.damaged;
      const next = op.setTo !== undefined ? op.setTo : Math.max(0, current + (op.delta ?? 0));
      const expected = (await expectedNow(tx, [op.variantId])).get(op.variantId)!.expected;
      await tx.stockCountOp.create({ data: { id: op.id, sessionId: id, variantId: op.variantId, field, delta: op.delta ?? null, setTo: op.setTo ?? null, adminId: actor.adminId } });
      await tx.stockCountSessionLine.update({
        where: { sessionId_variantId: { sessionId: id, variantId: op.variantId } },
        data: {
          [field]: next,
          counted: true,
          countedAt: new Date(),
          expectedAtCount: expected,
          countedByIds: line!.countedByIds.includes(actor.adminId) ? undefined : { push: actor.adminId },
        },
      });
      return true;
    });
    if (done) applied += 1;
    else skipped += 1;
  }
  await prisma.stockCountSession.update({ where: { id }, data: { updatedAt: new Date() } });
  // The touched lines as they stand now (others' taps included), so the phone shows the shared figure.
  const touched = await prisma.stockCountSessionLine.findMany({
    where: { sessionId: id, variantId: { in: [...new Set(input.ops.map((o) => o.variantId))] } },
    select: { variantId: true, good: true, damaged: true, counted: true },
  });
  return { applied, skipped, lines: touched };
}

export async function updateCountLine(id: string, variantId: string, input: CountLineUpdateInput): Promise<void> {
  await draft(id);
  const { count } = await prisma.stockCountSessionLine.updateMany({
    where: { sessionId: id, variantId },
    data: {
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
      ...(input.note !== undefined ? { note: input.note || null } : {}),
      ...(input.location !== undefined ? { location: input.location || null } : {}),
    },
  });
  if (!count) throw financeError(404, "COUNT_LINE_NOT_FOUND", "This item isn't on the count");
}

// ── Reading ──────────────────────────────────────────────────────────────────────────────────────────────────────────

type SessionRow = Prisma.StockCountSessionGetPayload<{ include: { createdBy: { select: { name: true } }; finalizedBy: { select: { name: true } }; _count: { select: { lines: true } } } }>;

function summaryOf(s: SessionRow, countedLines: number): CountSessionSummary {
  return {
    id: s.id,
    name: s.name,
    kind: s.kind as CountSessionKind,
    status: s.status as CountSessionStatus,
    blind: s.blind,
    lines: s._count.lines,
    countedLines,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    createdBy: s.createdBy?.name ?? null,
    finalizedAt: s.finalizedAt?.toISOString() ?? null,
    finalizedBy: s.finalizedBy?.name ?? null,
    correctsId: s.correctsId,
  };
}

const summaryInclude = { createdBy: { select: { name: true } }, finalizedBy: { select: { name: true } }, _count: { select: { lines: true } } } as const;

export async function listCountSessions(): Promise<{ drafts: CountSessionSummary[]; recent: CountSessionSummary[] }> {
  const [drafts, recent] = await Promise.all([
    prisma.stockCountSession.findMany({ where: { status: "DRAFT" }, orderBy: { updatedAt: "desc" }, include: summaryInclude }),
    prisma.stockCountSession.findMany({ where: { status: { in: ["FINAL", "CANCELLED"] } }, orderBy: { updatedAt: "desc" }, take: 20, include: summaryInclude }),
  ]);
  const ids = [...drafts, ...recent].map((s) => s.id);
  const counted = await prisma.stockCountSessionLine.groupBy({ by: ["sessionId"], where: { sessionId: { in: ids }, counted: true }, _count: { _all: true } });
  const byId = new Map(counted.map((c) => [c.sessionId, c._count._all]));
  return { drafts: drafts.map((s) => summaryOf(s, byId.get(s.id) ?? 0)), recent: recent.map((s) => summaryOf(s, byId.get(s.id) ?? 0)) };
}

export async function getCountSession(id: string, viewer: CountViewer): Promise<CountSessionView> {
  const s = await prisma.stockCountSession.findUnique({ where: { id }, include: summaryInclude });
  if (!s) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  const lines = await prisma.stockCountSessionLine.findMany({
    where: { sessionId: id },
    include: {
      variant: {
        select: {
          id: true, sku: true, size: true, color: true, productId: true,
          product: { select: { name: true, kind: true, stockUnit: true, category: { select: { name: true } } } },
          costState: { select: { avgUnitCost: true } },
        },
      },
    },
  });
  const ids = lines.map((l) => l.variantId);
  const sees = seesExpected(viewer, s.blind);
  const seesCost = sees && can(viewer, "costing.read");
  const repeatShort = await repeatShortfalls(ids);
  const [now, images, admins, previous] = await Promise.all([
    sees ? expectedNow(prisma, ids) : Promise.resolve(new Map<string, { expected: number; reserved: number; stock: number }>()),
    imagesFor(ids),
    prisma.adminUser.findMany({ where: { id: { in: [...new Set(lines.flatMap((l) => l.countedByIds))] } }, select: { id: true, name: true } }),
    s.correctsId ? prisma.stockCountSession.findUnique({ where: { id: s.correctsId }, select: { result: true } }) : Promise.resolve(null),
  ]);
  const names = new Map(admins.map((a) => [a.id, a.name]));
  // Sizes of the products on this count that aren't on it (a cycle count may pick one size of a product).
  const productIds = [...new Set(lines.map((l) => l.variant.productId))];
  const siblings = productIds.length
    ? await prisma.productVariant.groupBy({ by: ["productId"], where: { productId: { in: productIds }, isActive: true, ...countableWhere, id: { notIn: ids } }, _count: { _all: true } })
    : [];
  const otherSizes = Object.fromEntries(siblings.map((g) => [g.productId, g._count._all]));
  const prev = new Map(((previous?.result as unknown as { lines?: CountSessionResultLine[] } | null)?.lines ?? []).map((r) => [r.variantId, r.counted]));
  const finalResult = (s.result as unknown as { lines?: CountSessionResultLine[] } | null)?.lines ?? null;
  const linesView: CountSessionLineView[] = lines
    .map((l) => {
      const unit = unitOf(l.variant.product);
      const n = now.get(l.variantId);
      return {
        variantId: l.variantId,
        productId: l.variant.productId,
        productName: l.variant.product.name,
        categoryName: l.variant.product.category?.name ?? null,
        size: l.variant.size,
        color: l.variant.color,
        sku: l.variant.sku,
        unit,
        step: stepOf(unit),
        imageUrl: images.get(l.variantId) ?? null,
        good: l.good,
        damaged: l.damaged,
        counted: l.counted,
        countedAt: l.countedAt?.toISOString() ?? null,
        countedBy: l.countedByIds.map((a) => names.get(a) ?? "Someone"),
        reason: (l.reason as StockCountReason | null) ?? null,
        note: l.note,
        location: l.location,
        expected: sees ? (n?.expected ?? null) : null,
        difference: sees && l.counted && l.expectedAtCount !== null ? l.good - l.expectedAtCount : null,
        onOrders: sees ? (n?.reserved ?? null) : null,
        previous: prev.get(l.variantId) ?? null,
        unitCost: seesCost && l.variant.costState?.avgUnitCost != null ? Number(l.variant.costState.avgUnitCost) : null,
        repeatShort: repeatShort.has(l.variantId),
      };
    })
    .sort((a, b) => a.productName.localeCompare(b.productName) || a.sku.localeCompare(b.sku));
  return {
    ...summaryOf(s, lines.filter((l) => l.counted).length),
    seesExpected: sees,
    seesCost,
    canFinalize: can(viewer, "inventory.count_finalize"),
    unknownItems: ((Array.isArray(s.unknownItems) ? s.unknownItems : []) as Array<{ note: string; at: string; by: string | null }>).map((u) => ({ ...u, by: u.by ? (names.get(u.by) ?? null) : null })),
    linesView,
    otherSizes,
    result: sees ? finalResult : null,
  };
}

// ── Final ────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface PlannedLine {
  variantId: string;
  name: string;
  counted: number;
  reason: StockCountReason | null;
  note: string | null;
}

/**
 * Makes a draft final: every counted line is booked through the stock hub count (idempotent per chunk), carrying over
 * what moved since each line was counted. The plan is saved before booking, so a retry after a failure books the very
 * same lines (the count's idempotency key would refuse different ones). A full count must have every line counted;
 * other kinds book what was counted and leave the rest.
 */
export async function finalizeCountSession(id: string, actor: FinanceActor & { type: "ADMIN" }): Promise<CountSessionResultLine[]> {
  if (!actor.permissions.includes("inventory.count_finalize")) throw financeError(403, "COUNT_FINALIZE_FORBIDDEN", "The owner or a manager makes a count final");
  const s = await prisma.stockCountSession.findUnique({ where: { id }, select: { id: true, status: true, kind: true, result: true } });
  if (!s) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  if (s.status === "FINAL") return ((s.result as unknown as { lines?: CountSessionResultLine[] })?.lines ?? []);
  if (s.status !== "DRAFT") throw financeError(409, "COUNT_SESSION_CLOSED", "This count was cancelled");

  let plan = (s.result as unknown as { planned?: PlannedLine[] } | null)?.planned;
  if (!plan) {
    const lines = await prisma.stockCountSessionLine.findMany({
      where: { sessionId: id },
      include: { variant: { select: { size: true, color: true, product: { select: { name: true } } } } },
    });
    const uncounted = lines.filter((l) => !l.counted);
    if (s.kind === "FULL" && uncounted.length) {
      throw financeError(400, "COUNT_NOT_FINISHED", `${uncounted.length} item${uncounted.length === 1 ? " is" : "s are"} not counted yet — a full count has every item (enter 0 for none)`, {
        missing: uncounted.slice(0, 20).map((l) => variantLabel(l.variant)),
      });
    }
    const counted = lines.filter((l) => l.counted);
    if (!counted.length) throw financeError(400, "COUNT_NOTHING_COUNTED", "Nothing is counted yet");
    const now = await expectedNow(prisma, counted.map((l) => l.variantId));
    plan = counted.map((l) => {
      const expectedThen = l.expectedAtCount ?? now.get(l.variantId)!.expected;
      const carry = now.get(l.variantId)!.expected - expectedThen;
      const difference = l.good - expectedThen;
      // Damaged pieces on the shelf explain a shortfall by themselves when nobody gave a reason.
      const reason = (l.reason as StockCountReason | null) ?? (difference < 0 && l.damaged > 0 ? "DAMAGED" : null);
      const notes = [l.note, l.damaged > 0 ? `${l.damaged} damaged on the shelf` : null, l.location ? `at ${l.location}` : null].filter(Boolean).join(" · ");
      return { variantId: l.variantId, name: variantLabel(l.variant), counted: Math.max(0, l.good + carry), reason, note: notes || null };
    });
    // Reasons first: refuse before saving the plan, so the counter can still fix the sheet.
    const short = plan.filter((p) => {
      const n = now.get(p.variantId)!;
      return p.counted < n.expected && !p.reason;
    });
    if (short.length) {
      throw financeError(400, "COUNT_REASON", `Say why these are short: ${short.slice(0, 8).map((p) => p.name).join(", ")}${short.length > 8 ? ` and ${short.length - 8} more` : ""}`, {
        variantIds: short.map((p) => p.variantId),
      });
    }
    await prisma.stockCountSession.update({ where: { id }, data: { result: { planned: plan } as never } });
  }

  const { business } = await getFinanceContext();
  const date = businessToday(business);
  const out: CountSessionResultLine[] = [];
  const names = new Map(plan.map((p) => [p.variantId, p.name]));
  for (let i = 0; i < plan.length; i += LINES_PER_FINAL) {
    const chunk = plan.slice(i, i + LINES_PER_FINAL);
    const r = await recordCounts({ date, lines: chunk.map((p) => ({ variantId: p.variantId, counted: p.counted, reason: p.reason, note: p.note ?? undefined })) }, actor, `count-session:${id}:${i / LINES_PER_FINAL}`);
    for (const l of r.lines) {
      out.push({ variantId: l.variantId, name: names.get(l.variantId) ?? "", expected: l.expected, counted: l.counted, difference: l.difference, outcome: l.pendingApprovalId ? "WAITING" : l.difference ? "BOOKED" : "NONE" });
    }
  }
  await prisma.stockCountSession.update({ where: { id }, data: { status: "FINAL", finalizedById: actor.adminId, finalizedAt: new Date(), result: { planned: plan, lines: out } as never } });
  return out;
}

/** Items short in at least 2 of their last 3 counts (a shelf that keeps losing stock). */
export async function repeatShortfalls(variantIds: string[]): Promise<Set<string>> {
  if (!variantIds.length) return new Set();
  const rows = await prisma.stockCount.findMany({
    where: { variantId: { in: variantIds } },
    orderBy: { createdAt: "desc" },
    select: { variantId: true, counted: true, siteStock: true },
  });
  const seen = new Map<string, { n: number; short: number }>();
  for (const r of rows) {
    const s = seen.get(r.variantId) ?? { n: 0, short: 0 };
    if (s.n >= 3) continue;
    s.n += 1;
    if (r.counted < r.siteStock) s.short += 1;
    seen.set(r.variantId, s);
  }
  return new Set([...seen].filter(([, s]) => s.short >= 2).map(([id]) => id));
}

// ── Cycle counts ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * What is due for a count: each tracked item's class from the last 90 days' pieces sold (A: the items making the first
 * 80 % of them, B: the next 15 %, C: the rest and the unsold) with its interval (A 7 days, B 30, C 90), plus anything that
 * looks wrong whatever its class — stock below zero, short at its last count, a return since, never counted.
 */
export async function cycleSuggestions(now: Date = new Date()): Promise<CycleSuggestion[]> {
  const since = new Date(now.getTime() - 90 * 86_400_000);
  const variants = await prisma.productVariant.findMany({ where: { ...countableWhere, isActive: true, product: { deletedAt: null, trackInventory: true, fillToOrder: false } }, select: { id: true, stock: true } });
  const ids = variants.map((v) => v.id);
  const [sales, lastCounts, returns] = await Promise.all([
    prisma.orderItem.groupBy({ by: ["variantId"], where: { variantId: { in: ids }, order: { deletedAt: null, createdAt: { gte: since }, status: { notIn: ["CANCELLED"] } } }, _sum: { quantity: true } }),
    prisma.stockCount.findMany({ where: { variantId: { in: ids } }, orderBy: { createdAt: "desc" }, distinct: ["variantId"], select: { variantId: true, createdAt: true, counted: true, siteStock: true } }),
    prisma.stockMovement.groupBy({ by: ["variantId"], where: { variantId: { in: ids }, reason: "RETURN", createdAt: { gte: since } }, _max: { createdAt: true } }),
  ]);
  // Pieces sold in 90 days (how often an item moves decides how often it is counted).
  const value = new Map(sales.map((s) => [s.variantId!, Number(s._sum.quantity ?? 0)]));
  const ranked = [...variants].sort((a, b) => (value.get(b.id) ?? 0) - (value.get(a.id) ?? 0));
  const total = ranked.reduce((sum, v) => sum + (value.get(v.id) ?? 0), 0);
  const cls = new Map<string, CycleClass>();
  let running = 0;
  for (const v of ranked) {
    const val = value.get(v.id) ?? 0;
    const share = total > 0 ? running / total : 1;
    cls.set(v.id, val > 0 && share < 0.8 ? "A" : val > 0 && share < 0.95 ? "B" : "C");
    running += val;
  }
  const last = new Map(lastCounts.map((c) => [c.variantId, c]));
  const repeat = await repeatShortfalls(ids);
  const lastReturn = new Map(returns.map((r) => [r.variantId, r._max.createdAt]));
  const out: CycleSuggestion[] = [];
  for (const v of variants) {
    const c = cls.get(v.id) ?? "C";
    const lc = last.get(v.id);
    const reasons: string[] = [];
    if (!lc) reasons.push("Never counted");
    else if (now.getTime() - lc.createdAt.getTime() >= CYCLE_CLASS_DAYS[c] * 86_400_000) reasons.push(`Due (${c}: every ${CYCLE_CLASS_DAYS[c]} days)`);
    if (v.stock < 0) reasons.push("Stock below zero");
    if (repeat.has(v.id)) reasons.push("Short in 2 of the last 3 counts");
    else if (lc && lc.counted < lc.siteStock) reasons.push("Short at the last count");
    const ret = lastReturn.get(v.id);
    if (ret && (!lc || ret > lc.createdAt)) reasons.push("Returned since the last count");
    if (reasons.length) out.push({ variantId: v.id, cycleClass: c, lastCountedAt: lc?.createdAt.toISOString() ?? null, reasons });
  }
  const rank = { A: 0, B: 1, C: 2 } as const;
  // A repeat shortfall first (it keeps losing stock), then by class, the longest-uncounted first.
  const flagged = (s: CycleSuggestion) => (s.reasons.some((r) => r.startsWith("Short in 2")) ? 0 : 1);
  return out.sort((a, b) => flagged(a) - flagged(b) || rank[a.cycleClass] - rank[b.cycleClass] || (a.lastCountedAt ?? "").localeCompare(b.lastCountedAt ?? ""));
}
