import { OrderStatus, Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { businessToday, getFinanceContext } from "./finance-context";
import { toMajorNumber, toMinor, type FinanceViewer } from "./finance-values";
import { moneyMap } from "./custody.service";

/** The sale is booked on delivery, so until then a customer's payment is an advance and not money to give back. */
const STILL_TO_DELIVER: OrderStatus[] = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"];

/**
 * Who owes the business money, and which customers it owes (Money › Bills to pay › Owed to you, docs/FINANCE_SIMPLE.md).
 * Read only. Each customer row is an order's balance in the books' receivable account, so the rows, plus what the books
 * hold without an order, add up to "Customers still owe" on Money's Overview.
 */
export interface OwedOrder {
  orderId: string;
  /** Null when the order itself is gone; the books still hold the amount. */
  orderNumber: string | null;
  customerName: string | null;
  /** Only for somebody who may read orders. */
  customerPhone: string | null;
  amount: number;
  /** The first day the books have it, and how many days ago that is. */
  since: string;
  days: number;
  /** The courier brought less than the order says and nobody has said why yet. */
  needsDecision: boolean;
}

export async function owedToYou(viewer: FinanceViewer & { orders: boolean }) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  const today = businessToday(business);
  const [map, mapping] = await Promise.all([
    moneyMap({}, viewer),
    prisma.accountMapping.findUnique({ where: { businessId_key: { businessId: business.id, key: "asset.receivable_trade" } }, select: { accountId: true } }),
  ]);
  const rows = mapping
    ? await prisma.$queryRaw<Array<{ orderId: string; d: Prisma.Decimal; c: Prisma.Decimal; since: Date }>>`
        SELECT l."partyId" AS "orderId", COALESCE(SUM(l.debit), 0) AS d, COALESCE(SUM(l.credit), 0) AS c, MIN(e."entryDate") AS since
        FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId"
        WHERE e."businessId" = ${business.id} AND e.status = 'POSTED' AND e."entryDate" <= ${today}::date
          AND l."accountId" = ${mapping.accountId} AND l."partyType" = 'Order' AND l."partyId" IS NOT NULL
        GROUP BY l."partyId" HAVING COALESCE(SUM(l.debit), 0) <> COALESCE(SUM(l.credit), 0)`
    : [];
  const orders = new Map(
    (
      await prisma.order.findMany({
        where: { id: { in: rows.map((r) => r.orderId) } },
        select: { id: true, orderNumber: true, customerName: true, customerPhone: true, status: true, doorShortfallAt: true },
      })
    ).map((o) => [o.id, o]),
  );
  const all = rows.map((r) => {
    const o = orders.get(r.orderId);
    const since = r.since.toISOString().slice(0, 10);
    return { o, orderId: r.orderId, minor: toMinor(r.d, cur) - toMinor(r.c, cur), since, days: Math.max(0, Math.round((Date.parse(today) - Date.parse(since)) / 86_400_000)) };
  });
  const view = (r: (typeof all)[number], sign: 1 | -1): OwedOrder => ({
    orderId: r.orderId,
    orderNumber: r.o?.orderNumber ?? null,
    customerName: viewer.orders ? (r.o?.customerName ?? null) : null,
    customerPhone: viewer.orders ? (r.o?.customerPhone ?? null) : null,
    amount: toMajorNumber(sign * r.minor, cur),
    since: r.since,
    days: r.days,
    needsDecision: Boolean(r.o?.doorShortfallAt),
  });
  const oldestFirst = (a: OwedOrder, b: OwedOrder) => b.days - a.days || b.amount - a.amount;
  const over = all.filter((r) => r.minor < 0);
  const waiting = (r: (typeof all)[number]) => r.o != null && STILL_TO_DELIVER.includes(r.o.status);
  const t = map.totals;
  return {
    currency: cur,
    courier: t.courierReceivable,
    gateways: t.gatewayReceivable,
    /** Payments staff took that aren't in a cash, bank or wallet account yet. */
    notBanked: t.otherReceivable,
    customers: all.filter((r) => r.minor > 0).map((r) => view(r, 1)).sort(oldestFirst),
    /** In the books as owed by customers, with no order to show for it (an opening balance, say). */
    withoutOrder: toMajorNumber(toMinor(t.customerReceivables, cur) - all.reduce((s, r) => s + r.minor, 0), cur),
    /** Paid before delivery: the shop owes these customers their goods, not money. */
    paidAhead: over.filter(waiting).map((r) => view(r, -1)).sort(oldestFirst),
    /** The other way round: a finished order the customer paid more for than it came to. */
    toCustomers: over.filter((r) => !waiting(r)).map((r) => view(r, -1)).sort(oldestFirst),
  };
}
export type OwedToYou = Awaited<ReturnType<typeof owedToYou>>;
