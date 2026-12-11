/**
 * The buy list (stock page phase 4, owner 2026-12-02): what to buy now, from whom, for how many days — learned from this
 * shop's own records, the same way on every store (the arithmetic is in buy-plan.ts):
 *
 *   sales      units out per day over the last 8 weeks (orders less cancellations and returns), recent days weighing more;
 *              an item that started moving inside the window is averaged over the days it has existed
 *   ads        when ad spend over the last 3 full days runs above its 28-day average, demand is raised by the same share
 *              (at most +50%), and lowered when ads are cut (at most −30%) — the line says so
 *   supplier   the item's usual supplier, else the one it was bought from last; days to arrive learned from that
 *              supplier's receipts (order date → receipt date, median), else the item's own setting
 *   owed       units sold past the shelf are always bought (orders waiting), first, even past a piece target
 *
 * Bought items only (finished goods and materials); a fill-to-order size is filled, not bought.
 */
import { addDays } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getFinanceContext } from "../finance/finance-context";
import { lastPurchasePrice } from "./item-settings.service";
import { allStockItems } from "./stock-items.service";
import { allocatePieces, demandOf, learnedLeadDays, planQuantity } from "./buy-plan";

export const SALES_WINDOW_DAYS = 56;
export const HALF_LIFE_DAYS = 14;
const USE_REASONS = ["ORDER", "CANCELLATION", "RETURN"] as const;

export interface BuyPlanLine {
  variantId: string;
  sku: string;
  name: string;
  productName: string;
  size: string | null;
  color: string | null;
  unit: string;
  imageUrl: string | null;
  supplier: { id: string; name: string } | null;
  leadDays: number;
  leadLearned: boolean;
  perDay: number;
  free: number;
  owed: number;
  forOrders: number;
  daysLeft: number | null;
  /** What the rules say to buy for the days asked. */
  suggested: number;
  /** After a piece target, what this line gets (= suggested without one). */
  qty: number;
  unitCost: number | null;
  reason: string;
  /** The item's own settings (usual supplier, days to arrive / to cover) — the page can set the supplier from here. */
  settings: { preferredSupplierId: string | null; leadTimeDays: number; coverDays: number; reorderPoint: number | null; safetyStock: number | null };
}

export interface BuyPlan {
  today: string;
  coverDays: number;
  pieces: number | null;
  ads: { factor: number; note: string | null };
  lines: BuyPlanLine[];
  totals: { pieces: number; value: number; unpriced: number; ordersWaiting: number; owedPieces: number };
  suppliers: Array<{ id: string | null; name: string; leadDays: number | null; receipts: number }>;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

async function adsFactor(today: string): Promise<{ factor: number; note: string | null }> {
  const from = new Date(`${addDays(today, -31)}T00:00:00Z`);
  const rows = await prisma.adSpendDay.groupBy({ by: ["date"], where: { date: { gte: from, lt: new Date(`${today}T00:00:00Z`) } }, _sum: { amount: true } });
  if (rows.length < 7) return { factor: 1, note: null };
  const byDay = new Map(rows.map((r) => [r.date.toISOString().slice(0, 10), Number(r._sum.amount ?? 0)]));
  const recent = [1, 2, 3].map((d) => byDay.get(addDays(today, -d)) ?? 0);
  const before = Array.from({ length: 28 }, (_, i) => byDay.get(addDays(today, -4 - i)) ?? 0);
  const base = before.reduce((a, b) => a + b, 0) / before.length;
  const now = recent.reduce((a, b) => a + b, 0) / recent.length;
  if (base <= 0) return { factor: 1, note: null };
  const raw = now / base;
  const factor = Math.min(1.5, Math.max(0.7, raw));
  if (Math.abs(factor - 1) < 0.1) return { factor: 1, note: null };
  const pct = Math.round((factor - 1) * 100);
  return { factor, note: pct > 0 ? `Ads up ${pct}% these 3 days — demand raised to match` : `Ads down ${-pct}% these 3 days — demand lowered to match` };
}

export async function buyPlan(opts: { coverDays?: number; pieces?: number | null; supplierId?: string | null }, viewer: { canSeeCost: boolean }): Promise<BuyPlan> {
  const coverDays = Math.min(60, Math.max(1, Math.round(opts.coverDays ?? 7)));
  const [{ items, today }, { business }] = await Promise.all([allStockItems({ canSeeCost: true }), getFinanceContext()]);
  const bought = items.filter((i) => i.group !== "FILL_TO_ORDER" && (i.status !== "EMPTY" || i.figures.owed > 0));
  const ids = bought.map((i) => i.variantId);
  if (!ids.length) return { today, coverDays, pieces: opts.pieces ?? null, ads: { factor: 1, note: null }, lines: [], totals: { pieces: 0, value: 0, unpriced: 0, ordersWaiting: 0, owedPieces: 0 }, suppliers: [] };

  const tz = business.timezone;
  const since = new Date(Date.now() - SALES_WINDOW_DAYS * 86_400_000);
  // A size the owner stopped selling (marked sold out, on the variant or the whole product) is not bought again for demand,
  // only to cover customers already owed one (Tahafi 2026-12-11, Light Ash XL).
  const stoppedRows = await prisma.productVariant.findMany({ where: { id: { in: ids }, OR: [{ markedSoldOut: true }, { product: { markedSoldOut: true } }] }, select: { id: true } });
  const stopped = new Set(stoppedRows.map((v) => v.id));
  const [daily, firstMoves, last, receipts, ads] = await Promise.all([
    prisma.$queryRaw<Array<{ variantId: string; day: string; out: number }>>`
      SELECT "variantId", to_char(("createdAt" AT TIME ZONE ${tz})::date, 'YYYY-MM-DD') AS day, (-SUM(change))::int AS out
      FROM "StockMovement"
      WHERE "variantId" = ANY(${ids}) AND "createdAt" >= ${since} AND reason::text = ANY(${[...USE_REASONS]})
      GROUP BY 1, 2`,
    prisma.stockMovement.groupBy({ by: ["variantId"], where: { variantId: { in: ids } }, _min: { createdAt: true } }),
    lastPurchasePrice(ids),
    prisma.goodsReceipt.findMany({
      where: { status: "POSTED", purchaseOrderId: { not: null }, receiptDate: { gte: new Date(Date.now() - 180 * 86_400_000) } },
      select: { supplierId: true, receiptDate: true, purchaseOrder: { select: { orderDate: true } } },
    }),
    adsFactor(today),
  ]);

  // days to arrive, learned per supplier
  const leadSamples = new Map<string, number[]>();
  for (const r of receipts) {
    if (!r.purchaseOrder) continue;
    const d = Math.max(0, Math.round((r.receiptDate.getTime() - r.purchaseOrder.orderDate.getTime()) / 86_400_000));
    leadSamples.set(r.supplierId, [...(leadSamples.get(r.supplierId) ?? []), d]);
  }
  const supplierIds = [...new Set(bought.map((i) => i.settings.preferredSupplierId ?? last.get(i.variantId)?.supplierId).filter((x): x is string => Boolean(x)))];
  const suppliers = supplierIds.length ? await prisma.supplier.findMany({ where: { id: { in: supplierIds } }, select: { id: true, displayName: true } }) : [];
  const supplierName = new Map(suppliers.map((s) => [s.id, s.displayName]));

  const outBy = new Map<string, Map<string, number>>();
  for (const r of daily) {
    const m = outBy.get(r.variantId) ?? new Map<string, number>();
    m.set(r.day, Number(r.out));
    outBy.set(r.variantId, m);
  }
  const firstOf = new Map(firstMoves.map((f) => [f.variantId, f._min.createdAt]));

  const lines: BuyPlanLine[] = [];
  for (const i of bought) {
    const supplierId = i.settings.preferredSupplierId ?? last.get(i.variantId)?.supplierId ?? null;
    if (opts.supplierId && supplierId !== opts.supplierId) continue;
    const learned = supplierId ? learnedLeadDays(leadSamples.get(supplierId) ?? []) : null;
    const leadDays = learned ?? i.settings.leadTimeDays;
    // the days this item has existed inside the window (at least 7, so one early sale doesn't read as a trend)
    const first = firstOf.get(i.variantId);
    const age = first ? Math.ceil((Date.now() - first.getTime()) / 86_400_000) : SALES_WINDOW_DAYS;
    const days = Math.max(7, Math.min(SALES_WINDOW_DAYS, age));
    const m = outBy.get(i.variantId);
    const series = Array.from({ length: days }, (_, k) => Math.max(0, m?.get(addDays(today, -(days - 1 - k))) ?? 0));
    const d = demandOf(series, HALF_LIFE_DAYS);
    const perDay = d.perDay * ads.factor;
    const isStopped = stopped.has(i.variantId);
    if (isStopped && i.figures.owed <= 0) continue;
    const suggested = isStopped ? i.figures.owed : planQuantity({ perDay, sd: d.sd, leadDays, coverDays, free: i.figures.freeToSell, owed: i.figures.owed });
    if (suggested <= 0) continue;
    const daysLeft = perDay > 0 ? Math.floor(i.figures.freeToSell / perDay) : null;
    const reason = [
      i.figures.owed > 0 ? `${i.figures.owed} owed to customers` : null,
      isStopped ? "stopped selling — only what is owed" : null,
      perDay > 0 ? `sells ${round1(perDay)} a day` : "no recent sales",
      daysLeft !== null ? (daysLeft === 0 ? "none left to sell" : `lasts ${daysLeft} day${daysLeft === 1 ? "" : "s"}`) : null,
      `arrives in ~${leadDays} day${leadDays === 1 ? "" : "s"}${learned !== null ? "" : " (setting)"}`,
    ].filter(Boolean).join(" · ");
    lines.push({
      variantId: i.variantId, sku: i.sku, name: i.label, productName: i.productName, size: i.size, color: i.color, unit: i.unit, imageUrl: i.imageUrl,
      supplier: supplierId ? { id: supplierId, name: supplierName.get(supplierId) ?? "Supplier" } : null,
      leadDays, leadLearned: learned !== null, perDay: round1(perDay), free: i.figures.freeToSell, owed: i.figures.owed, forOrders: i.figures.forOrders, daysLeft,
      suggested, qty: suggested, unitCost: viewer.canSeeCost ? (last.get(i.variantId)?.unitCost ?? null) : null, reason,
      settings: { preferredSupplierId: i.settings.preferredSupplierId ?? null, leadTimeDays: i.settings.leadTimeDays, coverDays: i.settings.coverDays, reorderPoint: i.settings.reorderPoint ?? null, safetyStock: i.settings.safetyStock ?? null },
    });
  }

  const pieces = opts.pieces && opts.pieces > 0 ? Math.round(opts.pieces) : null;
  if (pieces) {
    const given = allocatePieces(lines.map((l) => ({ id: l.variantId, suggested: l.suggested, owed: l.owed, daysLeft: l.daysLeft })), pieces);
    for (const l of lines) l.qty = given.get(l.variantId) ?? 0;
  }
  // owed first, then soonest out, then by name
  lines.sort((a, b) => Number(b.owed > 0) - Number(a.owed > 0) || (a.daysLeft ?? 999) - (b.daysLeft ?? 999) || a.name.localeCompare(b.name));
  const chosen = lines.filter((l) => l.qty > 0);
  const ordersWaiting = chosen.length ? await prisma.order.count({ where: { deletedAt: null, courierConsignmentId: null, status: { in: ["PENDING", "CONFIRMED", "PROCESSING", "PACKED"] }, items: { some: { variantId: { in: chosen.filter((l) => l.owed > 0).map((l) => l.variantId) } } } } }) : 0;

  const bySupplier = new Map<string | null, { id: string | null; name: string; leadDays: number | null; receipts: number }>();
  for (const l of chosen) {
    const key = l.supplier?.id ?? null;
    if (!bySupplier.has(key)) bySupplier.set(key, { id: key, name: l.supplier?.name ?? "No usual supplier yet", leadDays: key ? learnedLeadDays(leadSamples.get(key) ?? []) : null, receipts: key ? (leadSamples.get(key)?.length ?? 0) : 0 });
  }
  return {
    today,
    coverDays,
    pieces,
    ads,
    lines: lines.filter((l) => l.qty > 0 || !pieces),
    totals: {
      pieces: chosen.reduce((s, l) => s + l.qty, 0),
      value: Math.round(chosen.reduce((s, l) => s + (l.unitCost ?? 0) * l.qty, 0)),
      unpriced: chosen.filter((l) => l.unitCost === null).length,
      ordersWaiting,
      owedPieces: chosen.reduce((s, l) => s + l.owed, 0),
    },
    suppliers: [...bySupplier.values()],
  };
}
