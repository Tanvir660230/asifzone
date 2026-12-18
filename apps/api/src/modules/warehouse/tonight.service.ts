/**
 * Tonight (docs/WAREHOUSE_OPERATIONS.md §3.6): the evening's packing on one screen. Read from what the shop does now —
 * one big label print around 9–10 pm, packing until about 1 am, goods from the supplier often taken into stock that same
 * night — so the screen shows, in order:
 *
 *   goods in    when stock was last received (the shelf check is only as fresh as that)
 *   print       confirmed / being-prepared orders whose pieces are all here and whose label isn't printed yet
 *   pack        labels printed before whose pieces are now here, not packed — the labels lying on the table
 *   waiting     a piece isn't on the shelf (no label for these, or the label waits)
 *   hand over   packed tonight, given to the courier tonight, packed and still here
 *
 * Read-only: nothing is reserved, booked, printed or moved from here. Orders on hold or still unconfirmed are not packing
 * work and stay out.
 */
import { addDays, businessDate, businessDayStartUtc, type PrintReadinessResponse, type TonightOrder, type TonightResponse } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getFinanceContext } from "../../domain/finance/finance-context";
import { printReadiness } from "./print-readiness";

/** A work night runs from noon to noon, store time — packing past midnight is still the same night. */
export function nightStart(now: Date, tz: string): Date {
  const today = businessDate(now, tz);
  const noon = new Date(businessDayStartUtc(today, tz).getTime() + 12 * 3_600_000);
  return now >= noon ? noon : new Date(businessDayStartUtc(addDays(today, -1), tz).getTime() + 12 * 3_600_000);
}

const STOCK_IN = ["RESTOCK", "PURCHASE_RECEIPT", "IMPORT"] as const;
/** One delivery: stock-in rows this close to the last one count as the same delivery. */
const DELIVERY_WINDOW_MS = 2 * 3_600_000;
/** More than this is not one evening's work: the oldest come first, the rest wait for the next look. */
const MAX_ORDERS = 300;

export async function tonight(now = new Date()): Promise<TonightResponse> {
  const { business } = await getFinanceContext();
  const since = nightStart(now, business.timezone);

  const [orders, lastIn, packedTonight, toHandOver, handedOverTonight] = await Promise.all([
    prisma.order.findMany({
      where: {
        deletedAt: null,
        status: { in: ["CONFIRMED", "PROCESSING"] },
        OR: [{ holdUntil: null }, { holdUntil: { lte: now } }],
      },
      orderBy: { createdAt: "asc" },
      take: MAX_ORDERS,
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        status: true,
        courierConsignmentId: true,
        courierExternal: true,
        items: { select: { productNameSnapshot: true, colorSnapshot: true, sizeSnapshot: true, quantity: true, restockedQuantity: true } },
      },
    }),
    prisma.stockMovement.findFirst({ where: { change: { gt: 0 }, reason: { in: [...STOCK_IN] } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.orderStatusHistory.findMany({ where: { status: "PACKED", createdAt: { gte: since } }, distinct: ["orderId"], select: { orderId: true } }).then((r) => r.length),
    prisma.order.count({ where: { deletedAt: null, status: "PACKED", handedOverAt: null } }),
    prisma.order.count({ where: { deletedAt: null, handedOverAt: { gte: since } } }),
  ]);

  let lastStockIn: TonightResponse["lastStockIn"] = null;
  if (lastIn) {
    const sum = await prisma.stockMovement.aggregate({
      where: { change: { gt: 0 }, reason: { in: [...STOCK_IN] }, createdAt: { gte: new Date(lastIn.createdAt.getTime() - DELIVERY_WINDOW_MS), lte: lastIn.createdAt } },
      _sum: { change: true },
    });
    lastStockIn = { at: lastIn.createdAt.toISOString(), pieces: sum._sum.change ?? 0 };
  }

  const ids = orders.map((o) => o.id);
  const [readiness, printedRows] = await Promise.all([
    ids.length ? printReadiness(ids, now) : Promise.resolve<PrintReadinessResponse>({ orders: {}, shortages: [] }),
    ids.length
      ? prisma.printRunItem.groupBy({ by: ["orderId"], where: { kind: "COURIER_LABEL", orderId: { in: ids } }, _min: { createdAt: true } })
      : Promise.resolve([]),
  ]);
  const printedAt = new Map(printedRows.map((r) => [r.orderId, r._min.createdAt?.toISOString() ?? null]));

  const toPrint: TonightOrder[] = [];
  const printedToPack: TonightOrder[] = [];
  const waiting: TonightOrder[] = [];
  for (const o of orders) {
    const r = readiness.orders[o.id];
    const row: TonightOrder = {
      id: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      status: o.status,
      printedAt: printedAt.get(o.id) ?? null,
      booked: Boolean(o.courierConsignmentId || o.courierExternal),
      items: o.items
        .filter((i) => i.quantity - i.restockedQuantity > 0)
        .map((i) => ({ product: i.productNameSnapshot, color: i.colorSnapshot, size: i.sizeSnapshot, quantity: i.quantity - i.restockedQuantity })),
      missing: r?.missing ?? [],
    };
    if (r && r.state !== "READY") waiting.push(row);
    else if (row.printedAt) printedToPack.push(row);
    else toPrint.push(row);
  }

  return {
    generatedAt: now.toISOString(),
    since: since.toISOString(),
    lastStockIn,
    toPrint,
    printedToPack,
    waiting,
    shortages: readiness.shortages,
    packedTonight,
    toHandOver,
    handedOverTonight,
  };
}
