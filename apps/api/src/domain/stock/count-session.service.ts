/**
 * Stock count sessions (owner 2026-12-02): a count done over time on a phone. Taps (+1, −1, a typed number) are applied
 * once each by their client id, so a phone that lost the network resends its queue and two people on one item add up.
 * The session stays a DRAFT — anyone may continue or correct it — until the owner or a manager makes it final
 * (count-session-final.ts); nothing about stock or money changes before that.
 *
 * Time: a line remembers what the books expected when it was first counted (or last typed as a total). Later +/− taps
 * add to the same count, so they keep that figure; the final carries the line to what the books expect then.
 *
 * Blind: staff without inventory.count_finalize count blind and can't open a count that isn't.
 */
import type { Prisma } from "@prisma/client";
import {
  CYCLE_DAILY_MAX,
  type CountLineUpdateInput,
  type CountOpsInput,
  type CountSessionKind,
  type CountSessionLineView,
  type CountSessionStatus,
  type CountSessionSummary,
  type CountSessionView,
  type CreateCountSessionInput,
  type StockCountReason,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { can } from "../auth/authorization";
import type { FinanceActor } from "../finance/finance-audit";
import { getFinanceContext } from "../finance/finance-context";
import { financeError } from "../finance/finance-values";
import { unitOf } from "./hub-entry";
import { imagesFor } from "./stock-images";
import { assertDraft, countableWhere, expectedNow, lockDraft, readResult, seesExpected, type CountViewer } from "./count-session-shared";
import { cycleSuggestions, repeatShortfalls } from "./cycle-count";
import { countableSizeWhere } from "./count-catalog";
import { GOODS_IN_KIND, assertNotGoodsIn, goodsInInfo, suggestedPrices } from "./goods-in.service";

export type { CountViewer } from "./count-session-shared";

type Admin = FinanceActor & { type: "ADMIN" };
type UnknownItem = { note: string; at: string; by: string | null };

/** +/− step: 10 for liquids and weights (ml, g), 1 for pieces. */
const stepOf = (unit: string) => (/^(ml|g|gm|gram|grams)$/i.test(unit) ? 10 : 1);
const unknownItemsOf = (json: Prisma.JsonValue | null): UnknownItem[] => (Array.isArray(json) ? (json as unknown as UnknownItem[]) : []);

function dateName(prefix: string, timeZone: string): string {
  return `${prefix} · ${new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short" }).format(new Date())}`;
}

// ── Creating ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const KIND_WORD: Record<CreateCountSessionInput["kind"], string> = { FULL: "Full count", CYCLE: "Cycle count", CUSTOM: "Count" };

type ChosenItems = { variantIds?: string[]; productIds?: string[]; categoryIds?: string[] };

async function variantsFor(input: CreateCountSessionInput | ({ kind: "CUSTOM" } & ChosenItems)): Promise<string[]> {
  if (input.kind === "FULL") {
    const all = await prisma.productVariant.findMany({ where: { ...countableWhere, ...countableSizeWhere }, select: { id: true } });
    return all.map((v) => v.id);
  }
  if (input.kind === "CYCLE") return (await cycleSuggestions()).slice(0, CYCLE_DAILY_MAX).map((s) => s.variantId);
  const chosen = input as ChosenItems;
  // A single size is taken as picked (even off sale); a whole product or category brings every size on sale, and an
  // off-sale size the books still hold (it may be on the shelf).
  const valid = await prisma.productVariant.findMany({
    where: {
      ...countableWhere,
      OR: [
        { id: { in: chosen.variantIds ?? [] } },
        { productId: { in: chosen.productIds ?? [] }, ...countableSizeWhere },
        { product: { categoryId: { in: chosen.categoryIds ?? [] }, deletedAt: null, trackInventory: true }, ...countableSizeWhere },
      ],
    },
    select: { id: true },
  });
  return valid.map((v) => v.id);
}

export async function createCountSession(input: CreateCountSessionInput, actor: Admin): Promise<{ id: string }> {
  const { business } = await getFinanceContext();
  const variantIds = await variantsFor(input);
  if (!variantIds.length) throw financeError(400, "COUNT_SESSION_EMPTY", input.kind === "CYCLE" ? "Nothing is due for a count today" : "None of these items is stock-tracked");
  return prisma.stockCountSession.create({
    data: {
      name: input.name?.trim() || dateName(KIND_WORD[input.kind], business.timezone),
      kind: input.kind,
      // Only someone who may finalize may open a count that isn't blind.
      blind: actor.permissions.includes("inventory.count_finalize") ? (input.blind ?? true) : true,
      createdById: actor.adminId,
      lines: { createMany: { data: variantIds.map((variantId) => ({ variantId })) } },
    },
    select: { id: true },
  });
}

/** Re-count the items of a final session: a new draft over the same items. */
export async function correctCountSession(id: string, actor: Admin): Promise<{ id: string }> {
  const original = await prisma.stockCountSession.findUnique({ where: { id }, include: { lines: { select: { variantId: true } } } });
  if (!original) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  assertNotGoodsIn(original.kind);
  if (original.status !== "FINAL") throw financeError(409, "COUNT_SESSION_NOT_FINAL", "Only a final count is corrected — a draft is edited directly");
  return prisma.stockCountSession.create({
    data: {
      name: `Correction · ${original.name}`.slice(0, 80),
      kind: "CORRECTION",
      blind: original.blind,
      correctsId: original.id,
      createdById: actor.adminId,
      lines: { createMany: { data: original.lines.map(({ variantId }) => ({ variantId })) } },
    },
    select: { id: true },
  });
}

// ── Editing a draft ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Adds single sizes, whole products or whole categories; says how many are new on the count. */
export async function addCountLines(id: string, input: ChosenItems): Promise<{ added: number }> {
  await assertDraft(id);
  const variantIds = await variantsFor({ kind: "CUSTOM", ...input });
  if (!variantIds.length) throw financeError(400, "COUNT_ITEM_NOT_TRACKED", "None of these is stock-tracked, so it can't be counted");
  const { count } = await prisma.stockCountSessionLine.createMany({ data: variantIds.map((variantId) => ({ sessionId: id, variantId })), skipDuplicates: true });
  return { added: count };
}

/** Takes an item off the sheet — only while nobody has counted it. */
export async function removeCountLine(id: string, variantId: string): Promise<void> {
  await assertDraft(id);
  const { count } = await prisma.stockCountSessionLine.deleteMany({ where: { sessionId: id, variantId, counted: false } });
  if (!count) throw financeError(409, "COUNT_LINE_COUNTED", "This item is already counted — set it to 0 instead");
}

export async function addUnknownItem(id: string, note: string, actor: { adminId: string }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockDraft(tx, id);
    const s = await tx.stockCountSession.findUniqueOrThrow({ where: { id }, select: { unknownItems: true } });
    const items = [...unknownItemsOf(s.unknownItems), { note, at: new Date().toISOString(), by: actor.adminId }];
    await tx.stockCountSession.update({ where: { id }, data: { unknownItems: items as unknown as Prisma.InputJsonValue } });
  });
}

export async function renameCountSession(id: string, name: string): Promise<void> {
  await assertDraft(id);
  await prisma.stockCountSession.update({ where: { id }, data: { name } });
}

/** Cancels a draft — not one whose final already booked part of it (that one is finished, not thrown away). */
export async function cancelCountSession(id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockDraft(tx, id);
    const s = await tx.stockCountSession.findUniqueOrThrow({ where: { id }, select: { result: true } });
    const r = readResult(s.result);
    if (r.booked?.length || r.pending) throw financeError(409, "COUNT_PARTLY_BOOKED", "Part of this count is already booked — finish it (Make final) instead of cancelling");
    await tx.stockCountSession.update({ where: { id }, data: { status: "CANCELLED" } });
  });
}

export async function updateCountLine(id: string, variantId: string, input: CountLineUpdateInput): Promise<void> {
  await assertDraft(id);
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

// ── Counting ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface CountedLine {
  variantId: string;
  good: number;
  damaged: number;
  counted: boolean;
  /** Changes with every tap — the phone keeps whichever figure is newer. */
  version: number;
}

type Op = CountOpsInput["ops"][number];

/** One tap, once (by its id), under the session's draft lock and the line's row lock (two phones on one item). */
async function applyOp(id: string, op: Op, adminId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockDraft(tx, id);
    if (await tx.stockCountOp.findUnique({ where: { id: op.id }, select: { id: true } })) return false;
    if (!(await tx.productVariant.findFirst({ where: { id: op.variantId, ...countableWhere }, select: { id: true } }))) {
      throw financeError(400, "COUNT_ITEM_NOT_TRACKED", "This item isn't stock-tracked", { opId: op.id });
    }
    // A tap on an item not on the sheet yet (a scanned sticker) adds it.
    await tx.stockCountSessionLine.upsert({ where: { sessionId_variantId: { sessionId: id, variantId: op.variantId } }, create: { sessionId: id, variantId: op.variantId }, update: {} });
    const [line] = await tx.$queryRaw<Array<{ good: number; damaged: number; counted: boolean; countedByIds: string[] }>>`
      SELECT "good", "damaged", "counted", "countedByIds" FROM "StockCountSessionLine" WHERE "sessionId" = ${id} AND "variantId" = ${op.variantId} FOR UPDATE`;
    const field = op.field ?? "good";
    const current = field === "good" ? line!.good : line!.damaged;
    const next = op.setTo !== undefined ? op.setTo : Math.max(0, current + (op.delta ?? 0));
    // What the books expect is taken when the line is first counted, or when its total is typed again — not on a later
    // +/− (that adds to the same count) nor on a damaged tap.
    const rebase = !line!.counted || (field === "good" && op.setTo !== undefined);
    const expected = rebase ? (await expectedNow(tx, [op.variantId])).get(op.variantId)!.expected : undefined;
    await tx.stockCountOp.create({ data: { id: op.id, sessionId: id, variantId: op.variantId, field, delta: op.delta ?? null, setTo: op.setTo ?? null, adminId } });
    await tx.stockCountSessionLine.update({
      where: { sessionId_variantId: { sessionId: id, variantId: op.variantId } },
      data: {
        [field]: next,
        counted: true,
        countedAt: new Date(),
        ...(expected !== undefined ? { expectedAtCount: expected } : {}),
        ...(line!.countedByIds.includes(adminId) ? {} : { countedByIds: { push: adminId } }),
      },
    });
    return true;
  });
}

export async function applyCountOps(id: string, input: CountOpsInput, actor: { adminId: string }): Promise<{ applied: number; skipped: number; lines: CountedLine[] }> {
  await assertDraft(id);
  let applied = 0;
  for (const op of input.ops) if (await applyOp(id, op, actor.adminId)) applied += 1;
  await prisma.stockCountSession.update({ where: { id }, data: { updatedAt: new Date() } });
  // The touched lines as they stand now (others' taps included), so the phone shows the shared figure.
  const touched = await prisma.stockCountSessionLine.findMany({
    where: { sessionId: id, variantId: { in: [...new Set(input.ops.map((o) => o.variantId))] } },
    select: { variantId: true, good: true, damaged: true, counted: true, updatedAt: true },
  });
  return { applied, skipped: input.ops.length - applied, lines: touched.map(({ updatedAt, ...l }) => ({ ...l, version: updatedAt.getTime() })) };
}

// ── Reading ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const summaryInclude = { createdBy: { select: { name: true } }, finalizedBy: { select: { name: true } }, _count: { select: { lines: true } } } as const;
type SessionRow = Prisma.StockCountSessionGetPayload<{ include: typeof summaryInclude }>;

function summaryOf(s: SessionRow, countedLines: number): CountSessionSummary {
  return {
    id: s.id,
    name: s.name,
    kind: s.kind as CountSessionKind,
    // A final under way reads as a draft that is busy; the screen shows it closed while it runs.
    status: (s.status === "FINALIZING" ? "DRAFT" : s.status) as CountSessionStatus,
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

export async function listCountSessions(): Promise<{ drafts: CountSessionSummary[]; recent: CountSessionSummary[] }> {
  const [drafts, recent] = await Promise.all([
    // goods in (kind RECEIPT) has its own list (goods-in.service.ts)
    prisma.stockCountSession.findMany({ where: { status: { in: ["DRAFT", "FINALIZING"] }, kind: { not: GOODS_IN_KIND } }, orderBy: { updatedAt: "desc" }, include: summaryInclude }),
    prisma.stockCountSession.findMany({ where: { status: { in: ["FINAL", "CANCELLED"] }, kind: { not: GOODS_IN_KIND } }, orderBy: { updatedAt: "desc" }, take: 20, include: summaryInclude }),
  ]);
  const counted = await prisma.stockCountSessionLine.groupBy({ by: ["sessionId"], where: { sessionId: { in: [...drafts, ...recent].map((s) => s.id) }, counted: true }, _count: { _all: true } });
  const countedOf = new Map(counted.map((c) => [c.sessionId, c._count._all]));
  const summary = (s: SessionRow) => summaryOf(s, countedOf.get(s.id) ?? 0);
  return { drafts: drafts.map(summary), recent: recent.map(summary) };
}

export async function getCountSession(id: string, viewer: CountViewer): Promise<CountSessionView> {
  const s = await prisma.stockCountSession.findUnique({ where: { id }, include: summaryInclude });
  if (!s) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  const lines = await prisma.stockCountSessionLine.findMany({
    where: { sessionId: id },
    include: {
      variant: {
        select: {
          sku: true, size: true, color: true, productId: true,
          product: { select: { name: true, kind: true, stockUnit: true, category: { select: { name: true } } } },
          costState: { select: { avgUnitCost: true } },
        },
      },
    },
  });
  const ids = lines.map((l) => l.variantId);
  const productIds = [...new Set(lines.map((l) => l.variant.productId))];
  // Goods in: "expected" is how many were asked for — never the books — and the receiver always sees it.
  const receipt = s.kind === GOODS_IN_KIND;
  const sees = receipt || seesExpected(viewer, s.blind);
  const seesCost = !receipt && sees && can(viewer, "costing.read");
  const [now, images, admins, previous, repeatShort, siblings] = await Promise.all([
    sees && !receipt ? expectedNow(prisma, ids) : Promise.resolve(null),
    imagesFor(ids),
    prisma.adminUser.findMany({ where: { id: { in: [...new Set(lines.flatMap((l) => l.countedByIds))] } }, select: { id: true, name: true } }),
    // A correction shows what the final it corrects booked — the books' figure, so never to a blind counter.
    sees && s.correctsId ? prisma.stockCountSession.findUnique({ where: { id: s.correctsId }, select: { result: true } }) : Promise.resolve(null),
    receipt ? Promise.resolve(new Set<string>()) : repeatShortfalls(ids),
    // Sizes of the products on this count that aren't on it (a cycle count may pick one size of a product).
    productIds.length
      ? prisma.productVariant.groupBy({ by: ["productId"], where: { productId: { in: productIds }, isActive: true, ...countableWhere, id: { notIn: ids } }, _count: { _all: true } })
      : Promise.resolve([]),
  ]);
  const names = new Map(admins.map((a) => [a.id, a.name]));
  const suggested = receipt ? await suggestedPrices(ids) : null;
  const previousCount = new Map((readResult(previous?.result ?? null).lines ?? []).map((r) => [r.variantId, r.counted]));

  const linesView = lines
    .map((l): CountSessionLineView => {
      const unit = unitOf(l.variant.product);
      const books = now?.get(l.variantId);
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
        expected: receipt ? l.ordered : (books?.expected ?? null),
        difference: receipt ? (l.counted && l.ordered !== null ? l.good - l.ordered : null) : sees && l.counted && l.expectedAtCount !== null ? l.good - l.expectedAtCount : null,
        onOrders: books?.reserved ?? null,
        ordered: receipt ? l.ordered : null,
        price: receipt ? (l.unitCost !== null ? Number(l.unitCost) : (suggested!.get(l.variantId) ?? null)) : null,
        previous: previousCount.get(l.variantId) ?? null,
        unitCost: seesCost && l.variant.costState?.avgUnitCost != null ? Number(l.variant.costState.avgUnitCost) : null,
        repeatShort: repeatShort.has(l.variantId),
        version: l.updatedAt.getTime(),
      };
    })
    .sort((a, b) => a.productName.localeCompare(b.productName) || a.sku.localeCompare(b.sku));

  return {
    ...summaryOf(s, lines.filter((l) => l.counted).length),
    finalizing: s.status === "FINALIZING",
    seesExpected: sees,
    seesCost,
    canFinalize: receipt ? can(viewer, "purchasing.receive") : can(viewer, "inventory.count_finalize"),
    unknownItems: unknownItemsOf(s.unknownItems).map((u) => ({ ...u, by: u.by ? (names.get(u.by) ?? null) : null })),
    linesView,
    otherSizes: Object.fromEntries(siblings.map((g) => [g.productId, g._count._all])),
    result: sees && !receipt ? (readResult(s.result).lines ?? null) : null,
    goodsIn: receipt ? await goodsInInfo(s, viewer) : null,
  };
}
