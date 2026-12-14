/**
 * Goods in (owner 2026-12-15): a supplier's delivery received by counting it — on the same phone screen as a stock count
 * (+/− per size, a typed number, scanning, two people at once, offline taps; count-session.service.ts does all of that).
 * A goods in is a StockCountSession of kind RECEIPT, never blind: the receiver sees how many were asked for.
 *
 *   start     the supplier, optionally what was asked for (sizes and how many) or whole products
 *   count     good and damaged per size; sizes not on the list are added by scanning or searching
 *   check     asked for vs came (short / extra), the price per piece (the last price paid, else the catalog cost, until
 *             someone types another) — every number stays editable until Done
 *   Done      the good pieces go into stock and, when asked, the supplier's bill is made to pay later:
 *               - before stock costing is live (Tahafi today): a RESTOCK per size, the catalog cost set from the price,
 *                 and a posted bill whose lines are the goods (one per product and price) on the inventory account — the
 *                 way YG lots were entered by hand until now
 *               - once costing is live (Asif Zone, Nasihamart): a posted goods receipt without an order (good accepted,
 *                 damaged rejected) and, when asked, its bill matched line by line — the same documents as Bought
 *             damaged pieces never go into stock and are never billed: they go back to the supplier
 *
 * Done is safe to press twice or to retry after a failure half-way: the session is FINALIZING while it runs (taps wait
 * and are refused after, as for a count), each step is recorded on the session before the next, the stock movements are
 * keyed to the session (a second run moves nothing) and the receipt and bill carry `goods-in:<id>:<step>` as evidence.
 */
import type { Prisma } from "@prisma/client";
import {
  createGoodsInSchema,
  goodsReceiptCreateSchema,
  supplierCreateSchema,
  supplierInvoiceCreateSchema,
  type CreateGoodsInInput,
  type FinishGoodsInInput,
  type GoodsInInfo,
  type GoodsInLinesInput,
  type GoodsInListResponse,
  type GoodsInOutcome,
  type GoodsInSummary,
  type UpdateGoodsInInput,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { can } from "../auth/authorization";
import type { FinanceActor } from "../finance/finance-audit";
import { businessToday, getFinanceContext } from "../finance/finance-context";
import { financeError, toMajorNumber, toMinor } from "../finance/finance-values";
import { resolveMappedAccount } from "../finance/chart.service";
import { createSupplier } from "../finance/suppliers.service";
import { createGoodsReceipt, postGoodsReceipt } from "../finance/goods-receipts.service";
import { createSupplierInvoice, postSupplierInvoice } from "../finance/supplier-invoices.service";
import { adjustVariantStockInTx, afterAdjustment, type AdjustResult } from "../../modules/inventory/inventory.service";
import { assertDraft, countableWhere, FINALIZING_STALE_MS, type CountViewer } from "./count-session-shared";
import { countableSizeWhere } from "./count-catalog";
import { costingLive, supplierByName } from "./purchase.service";
import { variantLabel } from "./hub-entry";

type Admin = FinanceActor & { type: "ADMIN" };

export const GOODS_IN_KIND = "RECEIPT";
const RECEIPT_REASON = "Goods in — counted on arrival";
const tag = (id: string, step: string) => `goods-in:${id}:${step}`;

/** What Done has done so far, kept on the session while it runs (and the outcome once it is FINAL). */
interface GoodsInState {
  steps?: { stockedAt?: string; supplierId?: string; receiptId?: string; receiptNumber?: string; invoiceId?: string; invoiceNumber?: string };
  outcome?: GoodsInOutcome;
}
const stateOf = (json: Prisma.JsonValue | null): GoodsInState => (json && typeof json === "object" && !Array.isArray(json) ? (json as unknown as GoodsInState) : {});
const stateJson = (s: GoodsInState) => s as unknown as Prisma.InputJsonValue;

async function receiptSession(id: string) {
  const s = await prisma.stockCountSession.findUnique({ where: { id } });
  if (!s || s.kind !== GOODS_IN_KIND) throw financeError(404, "GOODS_IN_NOT_FOUND", "Goods in not found");
  return s;
}

/** Refuses a goods in on the stock-count routes that would book it as a count. */
export function assertNotGoodsIn(kind: string) {
  if (kind === GOODS_IN_KIND) throw financeError(409, "GOODS_IN_NOT_A_COUNT", "This is a goods in — finish it from Stock › Goods in");
}

// ── Prices ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The price shown for a size until someone types one: what was paid for it at the last goods in, else its catalog cost.
 * Typed prices are stored on the line and always win.
 */
export async function suggestedPrices(variantIds: string[]): Promise<Map<string, number>> {
  if (!variantIds.length) return new Map();
  const [last, catalog] = await Promise.all([
    prisma.stockCountSessionLine.findMany({
      where: { variantId: { in: variantIds }, unitCost: { not: null }, session: { kind: GOODS_IN_KIND, status: "FINAL" } },
      orderBy: { updatedAt: "desc" },
      select: { variantId: true, unitCost: true },
    }),
    prisma.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, costPrice: true } }),
  ]);
  const out = new Map<string, number>();
  for (const v of catalog) if (v.costPrice !== null && Number(v.costPrice) > 0) out.set(v.id, Number(v.costPrice));
  // last paid wins over the catalog: the newest first, so set it once
  const seen = new Set<string>();
  for (const l of last) {
    if (seen.has(l.variantId)) continue;
    seen.add(l.variantId);
    out.set(l.variantId, Number(l.unitCost));
  }
  return out;
}

export async function goodsInInfo(session: { id: string; supplierName: string | null; reference: string | null; result: Prisma.JsonValue | null }, viewer: CountViewer): Promise<GoodsInInfo> {
  const { business } = await getFinanceContext();
  return {
    supplierName: session.supplierName ?? "",
    reference: session.reference,
    costingLive: await costingLive(business.id),
    canFinish: can(viewer, "purchasing.receive"),
    canBill: can(viewer, "ap.manage"),
    outcome: stateOf(session.result).outcome ?? null,
  };
}

// ── Starting and editing ─────────────────────────────────────────────────────────────────────────────────────────────

function dateWord(timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short" }).format(new Date());
}

export async function createGoodsIn(raw: CreateGoodsInInput, actor: Admin): Promise<{ id: string }> {
  const input = createGoodsInSchema.parse(raw);
  const { business } = await getFinanceContext();
  const asked = new Map((input.lines ?? []).map((l) => [l.variantId, l.ordered]));
  if (asked.size !== (input.lines ?? []).length) throw financeError(400, "GOODS_IN_LINE_TWICE", "Each size once — add the quantities together");
  const valid = await prisma.productVariant.findMany({
    where: { ...countableWhere, OR: [{ id: { in: [...asked.keys()] } }, { productId: { in: input.productIds ?? [] }, ...countableSizeWhere }] },
    select: { id: true },
  });
  const ok = new Set(valid.map((v) => v.id));
  const untracked = [...asked.keys()].filter((v) => !ok.has(v));
  if (untracked.length) throw financeError(400, "COUNT_ITEM_NOT_TRACKED", "Some of these sizes aren't stock-tracked, so they can't come into stock", { variantIds: untracked });
  return prisma.stockCountSession.create({
    data: {
      name: `${input.supplierName} · ${dateWord(business.timezone)}`.slice(0, 80),
      kind: GOODS_IN_KIND,
      blind: false,
      supplierName: input.supplierName,
      reference: input.reference,
      createdById: actor.adminId,
      lines: { createMany: { data: [...ok].map((variantId) => ({ variantId, ordered: asked.get(variantId) ?? null })) } },
    },
    select: { id: true },
  });
}

export async function updateGoodsIn(id: string, input: UpdateGoodsInInput): Promise<void> {
  const s = await receiptSession(id);
  await assertDraft(id);
  const supplierName = input.supplierName ?? s.supplierName ?? "";
  await prisma.stockCountSession.update({
    where: { id },
    data: {
      ...(input.supplierName !== undefined ? { supplierName: input.supplierName, name: s.name.replace(/^.*? · /, `${supplierName} · `).slice(0, 80) } : {}),
      ...(input.reference !== undefined ? { reference: input.reference || null } : {}),
    },
  });
}

/** Asked-for numbers and prices per size; a size not on the goods in yet is added (asked for, not counted yet). */
export async function setGoodsInLines(id: string, input: GoodsInLinesInput): Promise<void> {
  await receiptSession(id);
  await assertDraft(id);
  const ids = input.lines.map((l) => l.variantId);
  const valid = new Set((await prisma.productVariant.findMany({ where: { id: { in: ids }, ...countableWhere }, select: { id: true } })).map((v) => v.id));
  const bad = ids.filter((v) => !valid.has(v));
  if (bad.length) throw financeError(400, "COUNT_ITEM_NOT_TRACKED", "Some of these sizes aren't stock-tracked", { variantIds: bad });
  await prisma.$transaction(
    input.lines.map((l) => {
      const data = {
        ...(l.ordered !== undefined ? { ordered: l.ordered === 0 ? null : l.ordered } : {}),
        ...(l.price !== undefined ? { unitCost: l.price } : {}),
      };
      return prisma.stockCountSessionLine.upsert({ where: { sessionId_variantId: { sessionId: id, variantId: l.variantId } }, create: { sessionId: id, variantId: l.variantId, ...data }, update: data });
    }),
  );
  await prisma.stockCountSession.update({ where: { id }, data: { updatedAt: new Date() } });
}

// ── Listing ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function listGoodsIn(): Promise<GoodsInListResponse> {
  const select = { id: true, name: true, supplierName: true, status: true, updatedAt: true, finalizedAt: true, createdBy: { select: { name: true } } } as const;
  const [drafts, recent, suppliers] = await Promise.all([
    prisma.stockCountSession.findMany({ where: { kind: GOODS_IN_KIND, status: { in: ["DRAFT", "FINALIZING"] } }, orderBy: { updatedAt: "desc" }, select }),
    prisma.stockCountSession.findMany({ where: { kind: GOODS_IN_KIND, status: { in: ["FINAL", "CANCELLED"] } }, orderBy: { updatedAt: "desc" }, take: 20, select }),
    prisma.stockCountSession.findMany({ where: { kind: GOODS_IN_KIND, supplierName: { not: null }, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, take: 50, select: { supplierName: true } }),
  ]);
  const ids = [...drafts, ...recent].map((s) => s.id);
  const sums = ids.length
    ? await prisma.stockCountSessionLine.groupBy({ by: ["sessionId"], where: { sessionId: { in: ids } }, _sum: { ordered: true, good: true }, _count: { _all: true } })
    : [];
  const counted = ids.length ? await prisma.stockCountSessionLine.groupBy({ by: ["sessionId"], where: { sessionId: { in: ids }, counted: true }, _count: { _all: true } }) : [];
  const sumOf = new Map(sums.map((s) => [s.sessionId, s]));
  const countedOf = new Map(counted.map((c) => [c.sessionId, c._count._all]));
  const summary = (s: (typeof drafts)[number]): GoodsInSummary => ({
    id: s.id,
    name: s.name,
    supplierName: s.supplierName ?? "",
    status: (s.status === "FINALIZING" ? "DRAFT" : s.status) as GoodsInSummary["status"],
    lines: sumOf.get(s.id)?._count._all ?? 0,
    countedLines: countedOf.get(s.id) ?? 0,
    ordered: sumOf.get(s.id)?._sum.ordered ?? 0,
    pieces: sumOf.get(s.id)?._sum.good ?? 0,
    updatedAt: s.updatedAt.toISOString(),
    createdBy: s.createdBy?.name ?? null,
    finalizedAt: s.finalizedAt?.toISOString() ?? null,
  });
  return { drafts: drafts.map(summary), recent: recent.map(summary), suppliers: [...new Set(suppliers.map((s) => s.supplierName!).filter(Boolean))].slice(0, 8) };
}

// ── Done ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Takes the session for Done: DRAFT (or a Done that stopped long ago) → FINALIZING. Waits for taps in flight. */
async function claim(id: string): Promise<void> {
  const stale = new Date(Date.now() - FINALIZING_STALE_MS);
  const { count } = await prisma.stockCountSession.updateMany({
    where: { id, kind: GOODS_IN_KIND, OR: [{ status: "DRAFT" }, { status: "FINALIZING", updatedAt: { lt: stale } }] },
    data: { status: "FINALIZING" },
  });
  if (count) return;
  const s = await receiptSession(id);
  if (s.status === "FINALIZING") throw financeError(409, "COUNT_SESSION_FINALIZING", "This goods in is being finished right now");
  throw financeError(409, "COUNT_SESSION_CLOSED", s.status === "FINAL" ? "This goods in is already done" : "This goods in was cancelled");
}

const release = (id: string, state: GoodsInState) => prisma.stockCountSession.update({ where: { id }, data: { status: "DRAFT", result: stateJson(state) } });
const saveState = (id: string, state: GoodsInState) => prisma.stockCountSession.update({ where: { id }, data: { result: stateJson(state) } });

/** Finds a document a retry made already (by its evidence), else makes it. */
async function once(find: () => Promise<{ id: string } | null>, create: () => Promise<{ id: string }>): Promise<string> {
  return (await find())?.id ?? (await create()).id;
}

export async function finishGoodsIn(id: string, input: FinishGoodsInInput, actor: Admin): Promise<GoodsInOutcome> {
  const bill = input.bill ?? true;
  const before = await receiptSession(id);
  if (before.status === "FINAL") return stateOf(before.result).outcome!;
  // the route asks for purchasing.receive; the bill also needs ap.manage (checked on a real goods in, after it is found)
  if (bill && !actor.permissions.includes("ap.manage")) throw financeError(403, "GOODS_IN_BILL_FORBIDDEN", "Making the supplier's bill needs ap.manage — finish without the bill, or ask the owner");
  const supplierName = before.supplierName?.trim();
  if (!supplierName) throw financeError(400, "GOODS_IN_SUPPLIER", "Who did the goods come from?");

  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  const live = await costingLive(business.id);
  await claim(id);
  const state = stateOf((await prisma.stockCountSession.findUniqueOrThrow({ where: { id }, select: { result: true } })).result);
  state.steps ??= {};
  const steps = state.steps;
  try {
    const rows = await prisma.stockCountSessionLine.findMany({
      where: { sessionId: id },
      include: { variant: { select: { sku: true, size: true, color: true, productId: true, costPrice: true, product: { select: { name: true } } } } },
    });
    const came = rows.filter((l) => l.counted && l.good + l.damaged > 0);
    if (!came.some((l) => l.good > 0)) throw financeError(400, "GOODS_IN_EMPTY", "Nothing good is counted yet — count what came, then Done");
    const suggested = await suggestedPrices(came.map((l) => l.variantId));
    const priceOf = (l: (typeof rows)[number]) => (l.unitCost !== null ? Number(l.unitCost) : (suggested.get(l.variantId) ?? null));
    // Costing live: every piece goes into stock at its price, so every size that came needs one. A bill needs a price for
    // every good piece. Damaged pieces are never billed.
    const needPrice = came.filter((l) => (live || (bill && l.good > 0)) && !(priceOf(l)! > 0));
    if (needPrice.length) {
      throw financeError(400, "GOODS_IN_PRICE", `${needPrice.length} size${needPrice.length === 1 ? " has" : "s have"} no price — give the price per piece`, { variantIds: needPrice.map((l) => l.variantId) });
    }
    const name = (l: (typeof rows)[number]) => variantLabel(l.variant);
    const date = businessToday(business);
    const adminId = actor.adminId;

    // 1. supplier (found by name, else created)
    if (!steps.supplierId) {
      steps.supplierId = (await supplierByName(business.id, supplierName))
        ?? (await createSupplier(supplierCreateSchema.parse({ legalName: supplierName, displayName: supplierName, notes: "Created from Goods in" }), actor)).id;
      await saveState(id, state);
    }

    if (!live) {
      // 2a. simple mode: a restock per size (keyed to this goods in — a retry moves nothing twice), catalog cost from the price
      if (!steps.stockedAt) {
        const moved: AdjustResult[] = [];
        await prisma.$transaction(async (tx) => {
          const biz = await tx.financeBusiness.findUniqueOrThrow({ where: { id: business.id }, select: { inventoryCostingActivatedAt: true } });
          if (biz.inventoryCostingActivatedAt) throw financeError(409, "COSTING_NOW_ACTIVE", "Stock costing has just gone live — press Done again; it is booked with a goods receipt now");
          for (const l of came) {
            if (l.good <= 0) continue;
            moved.push(await adjustVariantStockInTx(tx, l.variantId, l.good, "RESTOCK", adminId, `Goods in: ${supplierName}${before.reference ? ` (${before.reference})` : ""}`, { source: { type: "GoodsIn", id } }));
            const price = priceOf(l);
            if (price && price > 0 && actor.permissions.includes("catalog.manage")) await tx.productVariant.update({ where: { id: l.variantId }, data: { costPrice: price } });
          }
          steps.stockedAt = new Date().toISOString();
          await tx.stockCountSession.update({ where: { id }, data: { result: stateJson(state) } });
        }, { timeout: 60_000 });
        for (const r of moved) afterAdjustment(r);
      }
      // 3a. the bill: the goods on the inventory account, one line per product and price (as YG lots were billed by hand)
      if (bill && !steps.invoiceId) {
        const inventory = await resolveMappedAccount(prisma, business.id, "asset.inventory");
        const groups = new Map<string, { product: string; price: number; qty: number; sizes: string[] }>();
        for (const l of came) {
          if (l.good <= 0) continue;
          const price = priceOf(l)!;
          const key = `${l.variant.productId}|${price}`;
          const g = groups.get(key) ?? { product: l.variant.product.name, price, qty: 0, sizes: [] };
          g.qty += l.good;
          g.sizes.push(`${[l.variant.color, l.variant.size].filter(Boolean).join(" ")} ${l.good}`);
          groups.set(key, g);
        }
        const pieces = came.reduce((s, l) => s + l.good, 0);
        steps.invoiceId = await once(
          () => prisma.supplierInvoice.findFirst({ where: { businessId: business.id, evidence: tag(id, "invoice"), status: { not: "VOID" } }, select: { id: true } }),
          () => createSupplierInvoice(supplierInvoiceCreateSchema.parse({
            kind: "INVOICE", supplierId: steps.supplierId, supplierRef: before.reference ?? `GOODS-IN-${date}-${pieces}PCS-${id.slice(-4).toUpperCase()}`, invoiceDate: date,
            notes: `Goods in ${date}, counted on arrival: ${[...groups.values()].map((g) => `${g.product} (${g.sizes.join(", ")})`).join("; ")}`.slice(0, 2000),
            evidence: tag(id, "invoice"),
            lines: [...groups.values()].map((g) => ({ lineType: "EXPENSE", expenseAccountId: inventory.id, description: `${g.product} x${g.qty} @${g.price}`.slice(0, 300), quantity: g.qty, unitPrice: g.price })),
          }), actor),
        );
        await saveState(id, state);
      }
    } else {
      // 2b. costing live: a goods receipt without an order — good accepted at the price, damaged rejected
      if (!steps.receiptId) {
        steps.receiptId = await once(
          () => prisma.goodsReceipt.findFirst({ where: { businessId: business.id, evidence: tag(id, "receipt"), status: { not: "REVERSED" } }, select: { id: true } }),
          () => createGoodsReceipt(goodsReceiptCreateSchema.parse({
            supplierId: steps.supplierId, receiptDate: date, supplierRef: before.reference, evidence: tag(id, "receipt"), directReason: RECEIPT_REASON,
            notes: `Counted on arrival (${before.name})`.slice(0, 2000),
            lines: came.map((l) => ({ variantId: l.variantId, qtyAccepted: l.good, qtyRejected: l.damaged, unitCost: priceOf(l) })),
          }), actor),
        );
        await saveState(id, state);
      }
      const posted = await postGoodsReceipt(steps.receiptId, {}, actor);
      if (steps.receiptNumber !== posted.receipt.number) {
        steps.receiptNumber = posted.receipt.number;
        await saveState(id, state);
      }
      // 3b. the bill, matched line by line to the receipt
      if (bill && !steps.invoiceId) {
        steps.invoiceId = await once(
          () => prisma.supplierInvoice.findFirst({ where: { businessId: business.id, evidence: tag(id, "invoice"), status: { not: "VOID" } }, select: { id: true } }),
          () => createSupplierInvoice(supplierInvoiceCreateSchema.parse({
            kind: "INVOICE", supplierId: steps.supplierId, supplierRef: before.reference ?? posted.receipt.number, invoiceDate: date, evidence: tag(id, "invoice"),
            notes: `Goods in ${posted.receipt.number}, counted on arrival`,
            lines: posted.receipt.lines.filter((l) => l.qtyAccepted > 0).map((l) => ({ lineType: "STOCK", goodsReceiptLineId: l.id, quantity: l.qtyAccepted, unitPrice: l.unitCost })),
          }), actor),
        );
        await saveState(id, state);
      }
    }
    if (bill && steps.invoiceId) {
      const posted = await postSupplierInvoice(steps.invoiceId, {}, actor);
      if (steps.invoiceNumber !== posted.invoice.number) {
        steps.invoiceNumber = posted.invoice.number;
        await saveState(id, state);
      }
    }

    const priced = came.filter((l) => priceOf(l) !== null);
    const valueMinor = priced.reduce((s, l) => s + toMinor(priceOf(l)!, cur) * l.good, 0);
    state.outcome = {
      mode: live ? "BOOKED" : "SIMPLE",
      supplierName,
      pieces: came.reduce((s, l) => s + l.good, 0),
      damaged: came.reduce((s, l) => s + l.damaged, 0),
      value: priced.length ? toMajorNumber(valueMinor, cur) : null,
      receiptNumber: steps.receiptNumber ?? null,
      invoiceId: bill ? (steps.invoiceId ?? null) : null,
      invoiceNumber: bill ? (steps.invoiceNumber ?? null) : null,
      lines: rows
        .filter((l) => l.counted || l.ordered !== null)
        .map((l) => ({ variantId: l.variantId, name: name(l), ordered: l.ordered, good: l.counted ? l.good : 0, damaged: l.counted ? l.damaged : 0, price: priceOf(l) })),
      doneAt: new Date().toISOString(),
      doneBy: (await prisma.adminUser.findUnique({ where: { id: adminId }, select: { name: true } }))?.name ?? null,
    };
    // the prices used are kept on the lines: the next goods in suggests them
    await prisma.$transaction([
      ...came.filter((l) => l.unitCost === null && priceOf(l) !== null).map((l) => prisma.stockCountSessionLine.update({ where: { id: l.id }, data: { unitCost: priceOf(l)! } })),
      prisma.stockCountSession.update({ where: { id }, data: { status: "FINAL", finalizedAt: new Date(), finalizedById: adminId, result: stateJson(state) } }),
    ]);
    return state.outcome;
  } catch (err) {
    await release(id, state);
    throw err;
  }
}
