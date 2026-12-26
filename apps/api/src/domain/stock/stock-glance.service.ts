/**
 * The whole shop's stock at a glance (docs/STOCK_HUB.md §7, top of /admin/stock): how many pieces there are, what they are
 * worth, where they are, and what moved each day. Finished goods only — oil in ml and stickers don't add up to pieces.
 *
 *   on the shelf  = free to sell + kept for orders not packed yet     (stock-items figures.onShelf)
 *   packed        = packed, waiting for the rider
 *   courier       = sent, not delivered or refused yet
 *   coming back   = refused / returned and not scanned in yet         (the Orders "Coming back" queue)
 *   owned         = the four together: each piece is in exactly one of them
 *
 * What a piece is worth: its running average once inventory costing is live; before that the product's own cost price, so
 * a shop that hasn't started costing sees a real figure instead of ৳0 — `basis` says which, and pieces with no cost at
 * all are counted (`piecesWithoutCost`), never valued at nothing silently. Selling worth is today's price. Money about
 * cost needs costing.read; without it those fields are null.
 *
 * Days: last night + came in − sold + back ± other = tonight, in pieces free to sell. "Sold" is orders placed, less those
 * cancelled before they left; "back" is parcels that returned. Tonight is today's stock and each earlier night is worked
 * backwards from it, so the newest figure is always the page's own. "Sent" (left with the courier) stands beside them:
 * those pieces left the count when they were ordered.
 */
import { Prisma } from "@prisma/client";
import { addDays, businessDate, businessDayStartUtc, type StockStatus } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { parcelQueueWhere } from "../../modules/orders/parcel-queues";
import { orderWhereContext } from "../../modules/orders/order.service";
import { getFinanceContext } from "../finance/finance-context";
import { toMajorNumber, toMinor } from "../finance/finance-values";
import { localTime, utcInstant } from "../metrics/store-time";
import { allStockItems } from "./stock-items.service";

export const GLANCE_DAYS = 14;

export interface StockPlace { pieces: number; orders: number; cost: number | null }

export interface StockGlanceDay {
  date: string;
  cameIn: number;
  sold: number;
  back: number;
  /** Counts, damage, loss, goods sent back to a supplier — signed. */
  other: number;
  /** Left with the courier that day. */
  sent: number;
  /** Free to sell at the end of the day (now, for today); below zero = owed. */
  left: number;
}

export interface StockGlanceProduct {
  productId: string;
  name: string;
  imageUrl: string | null;
  onShelf: number;
  owed: number;
  perDay: number;
  cost: number | null;
  sizes: Array<{ variantId: string; sku: string; size: string | null; color: string | null; onShelf: number; freeToSell: number; owed: number; daysLeft: number | null; status: StockStatus }>;
}

/** Order lines still ours in a set of orders: `coming` = what is on its way back, else everything not already restocked. */
interface Line { variantId: string; quantity: number; returnedQuantity: number; restockedQuantity: number }
export const unitsOut = (l: Line) => Math.max(0, l.quantity - l.restockedQuantity);
export const unitsComing = (l: Line, status: string) => Math.max(0, (status === "CANCELLED" ? l.quantity : l.returnedQuantity) - l.restockedQuantity);

const LINES = { select: { variantId: true, quantity: true, returnedQuantity: true, restockedQuantity: true } } as const;

export async function stockGlance(viewer: { canSeeCost: boolean }, days = GLANCE_DAYS, now = new Date()) {
  const [{ items, hub }, { business }, { parcel }] = await Promise.all([allStockItems(viewer), getFinanceContext(), orderWhereContext(now)]);
  const cur = business.baseCurrency;
  // the list is sorted by urgency; the hub keeps the catalog's order (product, then size)
  const order = new Map(hub.groups.flatMap((g) => g.items).map((i, at) => [i.variantId, at]));
  const goods = items.filter((i) => i.group !== "MATERIAL").sort((a, b) => order.get(a.variantId)! - order.get(b.variantId)!);
  const ids = goods.map((i) => i.variantId);
  const own = new Set(ids);

  const [prices, packed, courier, coming, moves] = await Promise.all([
    prisma.productVariant.findMany({ where: { id: { in: ids } }, select: { id: true, price: true, product: { select: { basePrice: true } } } }),
    prisma.order.findMany({ where: { deletedAt: null, status: "PACKED" }, select: { status: true, items: LINES } }),
    prisma.order.findMany({ where: { deletedAt: null, status: "SHIPPED" }, select: { status: true, items: LINES } }),
    prisma.order.findMany({ where: { deletedAt: null, ...parcelQueueWhere("comingBack", now, parcel) }, select: { status: true, statusChangedAt: true, items: LINES } }),
    dayMoves(ids, days, business.timezone, now),
  ]);

  const sellOf = new Map<string, number>();
  const costOf = new Map<string, number>();
  for (const p of prices) sellOf.set(p.id, toMinor(p.price ?? p.product.basePrice, cur));
  for (const i of goods) {
    const c = (hub.costingActive ? i.avgCost : null) ?? i.costPrice;
    if (c !== null) costOf.set(i.variantId, toMinor(c, cur));
  }

  const pieces = { onShelf: 0, forOrders: 0, freeToSell: 0, owed: 0, sizes: goods.length, products: new Set(goods.map((i) => i.productId)).size };
  let shelfCost = 0;
  let sells = 0;
  let margin = 0;
  let piecesWithoutCost = 0;
  let perDay = 0;
  for (const i of goods) {
    const f = i.figures;
    pieces.onShelf += f.onShelf;
    pieces.forOrders += f.forOrders;
    pieces.freeToSell += f.freeToSell;
    pieces.owed += f.owed;
    perDay += i.usedPerDay ?? 0;
    const sell = sellOf.get(i.variantId) ?? 0;
    const cost = costOf.get(i.variantId);
    sells += f.onShelf * sell;
    if (cost === undefined) piecesWithoutCost += f.onShelf;
    else {
      shelfCost += f.onShelf * cost;
      margin += f.onShelf * (sell - cost);
    }
  }

  const place = (orders: Array<{ status: string; items: Line[] }>, units: (l: Line, status: string) => number): StockPlace & { minor: number } => {
    let n = 0;
    let minor = 0;
    let withGoods = 0;
    for (const o of orders) {
      let mine = 0;
      for (const l of o.items) {
        if (!own.has(l.variantId)) continue;
        const u = units(l, o.status);
        mine += u;
        minor += u * (costOf.get(l.variantId) ?? 0);
      }
      n += mine;
      if (mine) withGoods += 1;
    }
    return { pieces: n, orders: withGoods, cost: viewer.canSeeCost ? toMajorNumber(minor, cur) : null, minor };
  };
  const p = place(packed, unitsOut);
  const c = place(courier, unitsOut);
  const b = place(coming, unitsComing);
  // the same line the Orders "Return overdue" queue draws
  const lateBefore = now.getTime() - parcel.returnNotBackDays * 86_400_000;
  const late = place(coming.filter((o) => o.statusChangedAt.getTime() < lateBefore), unitsComing);
  const plain = ({ minor: _minor, ...rest }: StockPlace & { minor: number }): StockPlace => rest;

  const grid = new Map<string, StockGlanceProduct & { minor: number; costed: boolean }>();
  for (const i of goods) {
    const g = grid.get(i.productId) ?? { productId: i.productId, name: i.productName, imageUrl: i.imageUrl, onShelf: 0, owed: 0, perDay: 0, cost: null, sizes: [], minor: 0, costed: false };
    g.onShelf += i.figures.onShelf;
    g.owed += i.figures.owed;
    g.perDay += i.usedPerDay ?? 0;
    const cost = costOf.get(i.variantId);
    if (cost !== undefined) { g.minor += i.figures.onShelf * cost; g.costed = true; }
    g.imageUrl ??= i.imageUrl;
    g.sizes.push({ variantId: i.variantId, sku: i.sku, size: i.size, color: i.color, onShelf: i.figures.onShelf, freeToSell: i.figures.freeToSell, owed: i.figures.owed, daysLeft: i.daysLeft, status: i.status });
    grid.set(i.productId, g);
  }

  const count = (s: StockStatus) => items.filter((i) => i.status === s).length;
  let left = goods.reduce((s, i) => s + i.stock, 0);
  const daily: StockGlanceDay[] = moves.map((m) => {
    const row = { ...m, left };
    left -= m.cameIn - m.sold + m.back + m.other;
    return row;
  });

  return {
    today: businessDate(now, business.timezone),
    pieces,
    /** What is on the shelf; null without costing.read. In BOOKS `cost` is the ledger's own figure, which leaves out pieces
     * already sold to an order; places.shelf values every piece on the shelf, so the four places add up to `owned`. */
    worth: viewer.canSeeCost
      ? { basis: hub.costingActive ? ("BOOKS" as const) : ("COST_PRICE" as const), cost: hub.costingActive ? toMajorNumber(goods.reduce((s, i) => s + toMinor(i.value, cur), 0), cur) : toMajorNumber(shelfCost, cur), sells: toMajorNumber(sells, cur), margin: toMajorNumber(margin, cur), piecesWithoutCost }
      : null,
    places: { shelf: { pieces: pieces.onShelf, orders: 0, cost: viewer.canSeeCost ? toMajorNumber(shelfCost, cur) : null } satisfies StockPlace, packed: plain(p), courier: plain(c), comingBack: { ...plain(b), late: { ...plain(late), days: parcel.returnNotBackDays } } },
    owned: { pieces: pieces.onShelf + p.pieces + c.pieces + b.pieces, cost: viewer.canSeeCost ? toMajorNumber(shelfCost + p.minor + c.minor + b.minor, cur) : null },
    /** Sizes and materials to act on, by the list's own status, so the tile and the list below it always agree. */
    attention: { owed: count("NEEDS_FILL"), out: count("OUT"), low: count("LOW") },
    pace: { perDay: Math.round(perDay * 10) / 10, daysLeft: perDay > 0 ? Math.floor(pieces.freeToSell / perDay) : null },
    days: daily,
    /** Every product with its sizes in catalog order, most pieces first — the page draws it as product × size. */
    products: [...grid.values()]
      .sort((a, b) => b.onShelf - a.onShelf || a.name.localeCompare(b.name))
      .map(({ minor, costed, ...g }): StockGlanceProduct => ({ ...g, perDay: Math.round(g.perDay * 10) / 10, cost: viewer.canSeeCost && costed ? toMajorNumber(minor, cur) : null })),
  };
}
export type StockGlance = Awaited<ReturnType<typeof stockGlance>>;

/** What moved on each of the last `days` business days, newest first, a quiet day included. */
async function dayMoves(ids: string[], days: number, timezone: string, now: Date): Promise<Array<Omit<StockGlanceDay, "left">>> {
  const today = businessDate(now, timezone);
  const dates = Array.from({ length: days }, (_, i) => addDays(today, -i));
  const empty = (date: string) => ({ date, cameIn: 0, sold: 0, back: 0, other: 0, sent: 0 });
  const by = new Map(dates.map((d) => [d, empty(d)]));
  if (!ids.length) return dates.map((d) => by.get(d)!);
  const since = utcInstant(businessDayStartUtc(dates[dates.length - 1]!, timezone));
  const [moved, sent] = await Promise.all([
    // a correction (reversesMovementId) carries its original's reason, so it nets inside the same column
    prisma.$queryRaw<Array<{ day: string; kind: "cameIn" | "sold" | "back" | "other"; n: number }>>(Prisma.sql`
      SELECT to_char(${localTime(`m."createdAt"`, timezone)}, 'YYYY-MM-DD') AS day,
             CASE WHEN m.reason IN ('RESTOCK', 'PURCHASE_RECEIPT', 'PRODUCTION_RECEIPT', 'IMPORT') THEN 'cameIn'
                  WHEN m.reason = 'RETURN' OR (m.reason = 'CANCELLATION' AND o."receivedBackAt" IS NOT NULL) THEN 'back'
                  WHEN m.reason IN ('ORDER', 'CANCELLATION') THEN 'sold'
                  ELSE 'other' END AS kind,
             SUM(m.change)::int AS n
      FROM "StockMovement" m LEFT JOIN "Order" o ON o.id = m."orderId"
      WHERE m."variantId" = ANY(${ids}) AND m."createdAt" >= ${since}
      GROUP BY 1, 2`),
    prisma.$queryRaw<Array<{ day: string; n: number }>>(Prisma.sql`
      SELECT to_char(${localTime(`COALESCE(o."handedOverAt", o."courierBookedAt")`, timezone)}, 'YYYY-MM-DD') AS day, SUM(i.quantity)::int AS n
      FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id
      WHERE o."deletedAt" IS NULL AND COALESCE(o."handedOverAt", o."courierBookedAt") >= ${since} AND i."variantId" = ANY(${ids})
        AND (o.status IN ('SHIPPED', 'DELIVERED', 'PARTIALLY_DELIVERED', 'RETURNED', 'REFUNDED')
             OR (o.status = 'CANCELLED' AND (o."handedOverAt" IS NOT NULL OR o."receivedBackAt" IS NOT NULL OR i."restockedQuantity" < i.quantity)))
      GROUP BY 1`),
  ]);
  for (const r of moved) {
    const row = by.get(r.day);
    if (row) row[r.kind] += r.kind === "sold" ? -r.n : r.n;
  }
  for (const r of sent) {
    const row = by.get(r.day);
    if (row) row.sent += r.n;
  }
  return dates.map((d) => by.get(d)!);
}
