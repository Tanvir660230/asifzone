/**
 * The buy list (stock page phase 4, owner 2026-12-02): what to buy now, from whom, for how many days — learned from this
 * shop's own records, the same way on every store (the arithmetic is in buy-plan.ts):
 *
 *   sales      units out per day over the last 8 weeks, recent days weighing more; an item that started moving inside the
 *              window is averaged over the days it has existed. Each order's cancellations and returns count on the day
 *              it was placed; bulk and free orders are left out; orders still open count at the share usually kept;
 *              days a size that can't sell past its shelf had none are left out (smarter demand, 2026-12-14)
 *   ads        the last 3 days' spend against what recent sales already reflect moves demand by half that change
 *              (−20% … +25%) — the plan says so
 *   supplier   the item's usual supplier, else the one it was bought from last; days to arrive learned from that
 *              supplier's receipts (order date → receipt date, median), else the item's own setting
 *   owed       units sold past the shelf are always bought (orders waiting), first, even past a piece target
 *   price      the last purchase price, else the average cost, else the cost price set on the size or product
 *
 * Bought items only (finished goods and materials); a fill-to-order size is filled, not bought.
 */
import { addDays } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getFinanceContext } from "../finance/finance-context";
import { ON_SHELF_STATUSES } from "./count.service";
import { lastPurchasePrice } from "./item-settings.service";
import { allStockItems } from "./stock-items.service";
import { BULK_ORDER_PIECES, SETTLE_AFTER_DAYS, adsFactorOf, allocatePieces, demandOf, expectedOut, learnedLeadDays, outOfStockDays, planQuantity, shrink, stageRates, type StageRates } from "./buy-plan";

export const SALES_WINDOW_DAYS = 56;
export const HALF_LIFE_DAYS = 14;
const USE_REASONS = ["ORDER", "CANCELLATION", "RETURN"] as const;
/** Orders not sent yet: they may still be cancelled, and then come back. */
const WAITING_STATUSES = ["PENDING", "CONFIRMED", "PROCESSING"] as const;
/** Orders on their way: they may only come back. */
const SENT_STATUSES = ["PACKED", "SHIPPED"] as const;
/** Orders that were sent and have ended — the base for the share that comes back. */
const ENDED_SENT_STATUSES = ["DELIVERED", "PARTIALLY_DELIVERED", "RETURNED", "REFUNDED"] as const;

export type PriceSource = "LAST_PURCHASE" | "AVERAGE_COST" | "COST_PRICE";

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
  /** Where unitCost came from; null when there is no price. */
  priceFrom: PriceSource | null;
  /** Pieces of this size in bulk or free orders inside the window, left out of the daily pace. */
  oneOffPieces: number;
  /** Days this size had none to sell, left out of the daily pace. */
  outOfStockDays: number;
  reason: string;
  /** The item's own settings (usual supplier, days to arrive / to cover) — the page can set the supplier from here. */
  settings: { preferredSupplierId: string | null; leadTimeDays: number; coverDays: number; reorderPoint: number | null; safetyStock: number | null };
}

export interface BuyPlan {
  today: string;
  coverDays: number;
  pieces: number | null;
  ads: { factor: number; note: string | null };
  /** How the demand was read, in plain words, for the top of the list (ads, orders that don't stick, one-offs). */
  notes: string[];
  /** The shop's learned rates (cancelled before sending, sent that come back) and the one-off pieces left out. */
  learned: { rates: StageRates; oneOffPieces: number };
  lines: BuyPlanLine[];
  totals: { pieces: number; value: number; unpriced: number; ordersWaiting: number; owedPieces: number };
  suppliers: Array<{ id: string | null; name: string; leadDays: number | null; receipts: number }>;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

async function adsFactor(today: string): Promise<{ factor: number; note: string | null }> {
  const from = new Date(`${addDays(today, -(SALES_WINDOW_DAYS + 1))}T00:00:00Z`);
  const rows = await prisma.adSpendDay.groupBy({ by: ["date"], where: { date: { gte: from, lt: new Date(`${today}T00:00:00Z`) } }, _sum: { amount: true } });
  return adsFactorOf(new Map(rows.map((r) => [r.date.toISOString().slice(0, 10), Number(r._sum.amount ?? 0)])), today, HALF_LIFE_DAYS);
}

export async function buyPlan(opts: { coverDays?: number; pieces?: number | null; supplierId?: string | null }, viewer: { canSeeCost: boolean }): Promise<BuyPlan> {
  const coverDays = Math.min(60, Math.max(1, Math.round(opts.coverDays ?? 7)));
  const [{ items, today }, { business }] = await Promise.all([allStockItems({ canSeeCost: true }), getFinanceContext()]);
  const bought = items.filter((i) => i.group !== "FILL_TO_ORDER" && (i.status !== "EMPTY" || i.figures.owed > 0));
  const ids = bought.map((i) => i.variantId);
  if (!ids.length) return { today, coverDays, pieces: opts.pieces ?? null, ads: { factor: 1, note: null }, notes: [], learned: { rates: { cancel: 0, ret: 0 }, oneOffPieces: 0 }, lines: [], totals: { pieces: 0, value: 0, unpriced: 0, ordersWaiting: 0, owedPieces: 0 }, suppliers: [] };

  const tz = business.timezone;
  const since = new Date(Date.now() - SALES_WINDOW_DAYS * 86_400_000);
  const settledBefore = new Date(Date.now() - SETTLE_AFTER_DAYS * 86_400_000);
  // a size that can't sell past its shelf: a day it had none says nothing about demand
  const shelfOnly = bought.filter((i) => (i.policy?.policy ?? "TRACKED") === "TRACKED").map((i) => i.variantId);
  // A size the owner stopped selling (marked sold out, on the variant or the whole product) is not bought again for demand,
  // only to cover customers already owed one (Tahafi 2026-12-11, Light Ash XL). Nor is a size that sells what is left.
  const [stoppedRows, costRows] = await Promise.all([
    prisma.productVariant.findMany({ where: { id: { in: ids }, OR: [{ markedSoldOut: true }, { product: { markedSoldOut: true } }, { stockPolicy: "TRACKED", product: { fillToOrder: false, stockPolicy: { not: "TRACKED" } } }] }, select: { id: true } }),
    prisma.productVariant.findMany({ where: { id: { in: ids } }, select: { id: true, costPrice: true, product: { select: { costPrice: true } } } }),
  ]);
  const stopped = new Set(stoppedRows.map((v) => v.id));
  const costPriceOf = new Map(costRows.map((v) => [v.id, v.costPrice ?? v.product.costPrice]));
  const [daily, outcomes, nets, firstMoves, last, receipts, ads] = await Promise.all([
    // units out per size per day — counted on the day the order was placed (its cancellations and returns with it),
    // split by where the order stands: settled, not sent yet, or on its way
    prisma.$queryRaw<Array<{ variantId: string; day: string; settled: number; waiting: number; sent: number; oneoff: number }>>`
      WITH pcs AS (
        SELECT i."orderId", SUM(i.quantity) AS n
        FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
        WHERE o."createdAt" >= ${since}
        GROUP BY 1
      ), ord AS (
        SELECT o.id, o."createdAt",
               o.status::text = ANY(${[...WAITING_STATUSES]}) AS waiting,
               o.status::text = ANY(${[...SENT_STATUSES]}) AS sent,
               ((o.total <= 0 AND NOT EXISTS (SELECT 1 FROM "ReturnRequest" rr WHERE rr."exchangeOrderId" = o.id))
                 OR COALESCE(p.n, 0) >= ${BULK_ORDER_PIECES}) AS oneoff
        FROM "Order" o LEFT JOIN pcs p ON p."orderId" = o.id
        WHERE o."createdAt" >= ${since} AND o."deletedAt" IS NULL
      )
      SELECT m."variantId",
             to_char((COALESCE(ord."createdAt", m."createdAt") AT TIME ZONE ${tz})::date, 'YYYY-MM-DD') AS day,
             COALESCE(SUM(-m.change) FILTER (WHERE ord.id IS NULL OR (NOT ord.oneoff AND NOT ord.waiting AND NOT ord.sent)), 0)::int AS settled,
             COALESCE(SUM(-m.change) FILTER (WHERE ord.waiting AND NOT ord.oneoff), 0)::int AS waiting,
             COALESCE(SUM(-m.change) FILTER (WHERE ord.sent AND NOT ord.oneoff), 0)::int AS sent,
             COALESCE(SUM(-m.change) FILTER (WHERE ord.oneoff), 0)::int AS oneoff
      FROM "StockMovement" m
      LEFT JOIN ord ON ord.id = m."orderId"
      WHERE m."variantId" = ANY(${ids}) AND m.reason::text = ANY(${[...USE_REASONS]})
        AND ((m."orderId" IS NULL AND m."createdAt" >= ${since}) OR ord.id IS NOT NULL)
      GROUP BY 1, 2`,
    // how orders end, per size: settled orders placed 2–8 weeks ago, bulk and free ones left out. Read from the orders'
    // own outcome (not stock movements), so swapping a size on an order is not a "cancellation".
    prisma.$queryRaw<Array<{ variantId: string; ordered: number; cancelled: number; shipped: number; returned: number }>>`
      WITH pcs AS (
        SELECT i."orderId", SUM(i.quantity) AS n
        FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
        WHERE o."createdAt" >= ${since} AND o."createdAt" < ${settledBefore}
        GROUP BY 1
      ), ord AS (
        SELECT o.id, o.status::text AS status
        FROM "Order" o JOIN pcs p ON p."orderId" = o.id
        WHERE o."deletedAt" IS NULL AND o.total > 0 AND p.n < ${BULK_ORDER_PIECES}
          -- only orders past the cancel point: cancelled, or sent (on its way or ended); still waiting says nothing yet
          AND o.status::text <> ALL(${[...WAITING_STATUSES]})
          AND NOT (o.status::text = 'PARTIALLY_DELIVERED' AND o."partialDeliveryReconciledAt" IS NULL)
      )
      SELECT i."variantId",
             SUM(i.quantity)::int AS ordered,
             COALESCE(SUM(i.quantity) FILTER (WHERE ord.status = 'CANCELLED'), 0)::int AS cancelled,
             COALESCE(SUM(i.quantity) FILTER (WHERE ord.status = ANY(${[...ENDED_SENT_STATUSES]})), 0)::int AS shipped,
             COALESCE(SUM(CASE WHEN ord.status IN ('RETURNED', 'REFUNDED') THEN i.quantity
                               WHEN ord.status IN ('DELIVERED', 'PARTIALLY_DELIVERED') THEN i."returnedQuantity" ELSE 0 END), 0)::int AS returned
      FROM "OrderItem" i JOIN ord ON ord.id = i."orderId"
      WHERE i."variantId" IS NOT NULL
      GROUP BY 1`,
    // every change per day, to rebuild the shelf backwards (sizes that can't sell past it only)
    shelfOnly.length
      ? prisma.$queryRaw<Array<{ variantId: string; day: string; net: number; sold: number }>>`
          SELECT "variantId", to_char(("createdAt" AT TIME ZONE ${tz})::date, 'YYYY-MM-DD') AS day, SUM(change)::int AS net,
                 COALESCE(-SUM(change) FILTER (WHERE reason::text = 'ORDER'), 0)::int AS sold
          FROM "StockMovement"
          WHERE "variantId" = ANY(${shelfOnly}) AND "createdAt" >= ${since}
          GROUP BY 1, 2`
      : Promise.resolve([] as Array<{ variantId: string; day: string; net: number; sold: number }>),
    prisma.stockMovement.groupBy({ by: ["variantId"], where: { variantId: { in: ids } }, _min: { createdAt: true } }),
    lastPurchasePrice(ids),
    prisma.goodsReceipt.findMany({
      where: { status: "POSTED", purchaseOrderId: { not: null }, receiptDate: { gte: new Date(Date.now() - 180 * 86_400_000) } },
      select: { supplierId: true, receiptDate: true, purchaseOrder: { select: { orderDate: true } } },
    }),
    adsFactor(today),
  ]);
  // the shop's rates from every size, then each size's own pulled toward them
  const outcomeOf = new Map(outcomes.map((o) => [o.variantId, { ordered: Number(o.ordered), cancelled: Number(o.cancelled), shipped: Number(o.shipped), returned: Number(o.returned) }]));
  const shopCounts = [...outcomeOf.values()].reduce((a, o) => ({ ordered: a.ordered + o.ordered, cancelled: a.cancelled + o.cancelled, shipped: a.shipped + o.shipped, returned: a.returned + o.returned }), { ordered: 0, cancelled: 0, shipped: 0, returned: 0 });
  const shopRates = stageRates(shopCounts);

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
  const oneOffBy = new Map<string, Map<string, number>>();
  for (const r of daily) {
    const m = outBy.get(r.variantId) ?? new Map<string, number>();
    m.set(r.day, expectedOut({ settled: Number(r.settled), waiting: Number(r.waiting), sent: Number(r.sent) }, shrink(outcomeOf.get(r.variantId), shopRates)));
    outBy.set(r.variantId, m);
    if (Number(r.oneoff) > 0) oneOffBy.set(r.variantId, (oneOffBy.get(r.variantId) ?? new Map<string, number>()).set(r.day, Number(r.oneoff)));
  }
  // both keyed by the day each movement happened, so the shelf rebuild and "sold nothing" agree
  const netBy = new Map<string, Map<string, number>>();
  const soldBy = new Map<string, Map<string, number>>();
  for (const r of nets) {
    netBy.set(r.variantId, (netBy.get(r.variantId) ?? new Map<string, number>()).set(r.day, Number(r.net)));
    soldBy.set(r.variantId, (soldBy.get(r.variantId) ?? new Map<string, number>()).set(r.day, Number(r.sold)));
  }
  const shelfOnlySet = new Set(shelfOnly);
  const firstOf = new Map(firstMoves.map((f) => [f.variantId, f._min.createdAt]));

  const lines: BuyPlanLine[] = [];
  let oneOffTotal = 0;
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
    const dayList = Array.from({ length: days }, (_, k) => addDays(today, -(days - 1 - k)));
    const empty = shelfOnlySet.has(i.variantId) ? outOfStockDays(dayList, netBy.get(i.variantId) ?? new Map(), i.stock, soldBy.get(i.variantId) ?? new Map()) : new Set<string>();
    // days left out keep their real age, so an old selling day is not weighed as if it were this week
    const kept = dayList.map((day, k) => ({ day, age: days - 1 - k })).filter((x) => !empty.has(x.day));
    const d = demandOf(kept.map((x) => Math.max(0, m?.get(x.day) ?? 0)), HALF_LIFE_DAYS, kept.map((x) => x.age));
    const perDay = d.perDay * ads.factor;
    const isStopped = stopped.has(i.variantId);
    if (isStopped && i.figures.owed <= 0) continue;
    const suggested = isStopped ? i.figures.owed : planQuantity({ perDay, sd: d.sd, leadDays, coverDays, free: i.figures.freeToSell, owed: i.figures.owed });
    if (suggested <= 0) continue;
    const daysLeft = perDay > 0 ? Math.floor(i.figures.freeToSell / perDay) : null;
    // one-offs inside this size's own window only
    const oneOff = dayList.reduce((a, day) => a + (oneOffBy.get(i.variantId)?.get(day) ?? 0), 0);
    oneOffTotal += oneOff;
    const lastBuy = last.get(i.variantId)?.unitCost ?? null;
    const costPrice = costPriceOf.get(i.variantId);
    const [unitCost, priceFrom]: [number | null, PriceSource | null] =
      lastBuy !== null ? [lastBuy, "LAST_PURCHASE"] : i.avgCost != null && i.avgCost > 0 ? [i.avgCost, "AVERAGE_COST"] : costPrice != null && Number(costPrice) > 0 ? [Number(costPrice), "COST_PRICE"] : [null, null];
    const reason = [
      i.figures.owed > 0 ? `${i.figures.owed} owed to customers` : null,
      isStopped ? "stopped selling — only what is owed" : null,
      perDay > 0 ? `sells ${round1(perDay)} a day` : "no recent sales",
      daysLeft !== null ? (daysLeft === 0 ? "none left to sell" : `lasts ${daysLeft} day${daysLeft === 1 ? "" : "s"}`) : null,
      `arrives in ~${leadDays} day${leadDays === 1 ? "" : "s"}${learned !== null ? "" : " (setting)"}`,
      oneOff > 0 ? `${oneOff} in bulk or free orders left out` : null,
      empty.size > 0 ? `${empty.size} day${empty.size === 1 ? "" : "s"} with none to sell left out` : null,
    ].filter(Boolean).join(" · ");
    lines.push({
      variantId: i.variantId, sku: i.sku, name: i.label, productName: i.productName, size: i.size, color: i.color, unit: i.unit, imageUrl: i.imageUrl,
      supplier: supplierId ? { id: supplierId, name: supplierName.get(supplierId) ?? "Supplier" } : null,
      leadDays, leadLearned: learned !== null, perDay: round1(perDay), free: i.figures.freeToSell, owed: i.figures.owed, forOrders: i.figures.forOrders, daysLeft,
      suggested, qty: suggested, unitCost: viewer.canSeeCost ? unitCost : null, priceFrom: viewer.canSeeCost ? priceFrom : null,
      oneOffPieces: oneOff, outOfStockDays: empty.size, reason,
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
  // orders still waiting for these pieces: the same rule as the shelf (count.service) — booked with the courier or not,
  // an order is on the shelf until it is packed (Tahafi books parcels before the goods are in)
  const ordersWaiting = chosen.length ? await prisma.order.count({ where: { deletedAt: null, status: { in: [...ON_SHELF_STATUSES] }, items: { some: { variantId: { in: chosen.filter((l) => l.owed > 0).map((l) => l.variantId) } } } } }) : 0;

  const bySupplier = new Map<string | null, { id: string | null; name: string; leadDays: number | null; receipts: number }>();
  for (const l of chosen) {
    const key = l.supplier?.id ?? null;
    if (!bySupplier.has(key)) bySupplier.set(key, { id: key, name: l.supplier?.name ?? "No usual supplier yet", leadDays: key ? learnedLeadDays(leadSamples.get(key) ?? []) : null, receipts: key ? (leadSamples.get(key)?.length ?? 0) : 0 });
  }
  const oneOffPieces = oneOffTotal;
  const notes = [
    ads.note,
    shopRates.cancel >= 0.05 || shopRates.ret >= 0.05
      ? `About ${Math.round(shopRates.cancel * 100)}% of ordered pieces are cancelled before sending and ${Math.round(shopRates.ret * 100)}% of sent ones come back — open orders count at what usually sticks, size by size`
      : null,
    oneOffPieces > 0 ? `${oneOffPieces} piece${oneOffPieces === 1 ? "" : "s"} in bulk (${BULK_ORDER_PIECES}+ pieces) or free orders left out of the daily pace` : null,
  ].filter((n): n is string => Boolean(n));
  return {
    today,
    coverDays,
    pieces,
    ads,
    notes,
    learned: { rates: shopRates, oneOffPieces },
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
