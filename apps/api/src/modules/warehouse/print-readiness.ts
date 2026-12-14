/**
 * Print readiness (docs/WAREHOUSE_OPERATIONS.md §3.5): before courier labels are printed, which of the asked orders have
 * every piece on the shelf. Printing a label for an order whose piece is not here is what goes wrong after the print — so
 * the print page puts these first and keeps the rest apart.
 *
 * Derived on read, nothing stored, nothing reserved, never a sold-out mark (stock 0 only means "not here yet").
 *
 *   on the shelf = max(0, stock + units on orders still on the shelf)        (stock is net of them — count.service)
 *
 * and the pieces on the shelf go to every waiting order of that variant — not only the asked ones — in the order the shop
 * would pack them: a label already printed first (that parcel is being made), then being prepared, confirmed, on hold,
 * pending; oldest first inside each. Products not stock-tracked are always there. Attar filled to order uses its own fill
 * readiness (fill-status.service), which already shares filled bottles oldest first.
 */
import type { OrderPrintReadiness, OrderStatus, PrintMissingLine, PrintReadinessResponse, PrintReadinessState, PrintShortage } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { ON_SHELF_STATUSES, reservedNotDispatched } from "../../domain/stock/count.service";
import { waitingLines } from "../../domain/stock/fill-status.service";

export interface ShelfClaim {
  orderId: string;
  orderItemId: string;
  variantId: string;
  units: number;
  /** The order's courier label was printed before. */
  printed: boolean;
  status: OrderStatus;
  placedAt: Date;
  held?: boolean;
}

const STATUS_RANK: Partial<Record<OrderStatus, number>> = { PROCESSING: 0, CONFIRMED: 1, PENDING: 3 };
const rank = (c: ShelfClaim) => (c.printed ? -1 : c.held ? 2 : (STATUS_RANK[c.status] ?? 1));

/** Pure: how many units of each claim the shelf covers. Claims are shared per variant in packing priority. */
export function coverClaims(onShelf: Map<string, number>, claims: ShelfClaim[]): Map<string, number> {
  const left = new Map([...onShelf].map(([id, n]) => [id, Math.max(0, n)]));
  const ordered = [...claims].sort((a, b) => rank(a) - rank(b) || a.placedAt.getTime() - b.placedAt.getTime() || a.orderItemId.localeCompare(b.orderItemId));
  const have = new Map<string, number>();
  for (const c of ordered) {
    const free = left.get(c.variantId) ?? 0;
    const got = Math.min(c.units, free);
    left.set(c.variantId, free - got);
    have.set(c.orderItemId, got);
  }
  return have;
}

/** Pure: an order's place on the print page. A running hold, then an unconfirmed order, is checked before its stock. */
export function readinessState(o: { status: OrderStatus; holdUntil: Date | null; missing: number }, now: Date): PrintReadinessState {
  if (!(ON_SHELF_STATUSES as readonly string[]).includes(o.status)) return "READY";
  if (o.holdUntil && o.holdUntil > now) return "HELD";
  if (o.status === "PENDING") return "UNCONFIRMED";
  return o.missing > 0 ? "SHORT" : "READY";
}

export async function printReadiness(orderIds: string[], now = new Date()): Promise<PrintReadinessResponse> {
  const asked = await prisma.order.findMany({
    where: { id: { in: [...new Set(orderIds)] } },
    select: {
      id: true,
      status: true,
      holdUntil: true,
      items: {
        select: {
          id: true,
          variantId: true,
          quantity: true,
          restockedQuantity: true,
          productNameSnapshot: true,
          colorSnapshot: true,
          sizeSnapshot: true,
        },
      },
    },
  });
  const onShelfStatus = (s: OrderStatus) => (ON_SHELF_STATUSES as readonly string[]).includes(s);
  const lines = asked.filter((o) => onShelfStatus(o.status)).flatMap((o) => o.items.filter((i) => i.quantity - i.restockedQuantity > 0));
  // No OrderItem → variant relation: the line keeps its variantId, the product's stock rules are read from the variant.
  const kinds = new Map(
    (await prisma.productVariant.findMany({ where: { id: { in: [...new Set(lines.map((i) => i.variantId))] } }, select: { id: true, product: { select: { trackInventory: true, fillToOrder: true } } } }))
      .map((v) => [v.id, v.product]),
  );
  // A variant since deleted is not counted (nothing to pick it from); an untracked product is always there.
  const tracked = (i: { variantId: string }) => kinds.get(i.variantId)?.trackInventory === true;
  const shelfIds = [...new Set(lines.filter((i) => tracked(i) && !kinds.get(i.variantId)?.fillToOrder).map((i) => i.variantId))];
  const fillIds = [...new Set(lines.filter((i) => tracked(i) && kinds.get(i.variantId)?.fillToOrder).map((i) => i.variantId))];

  const have = new Map<string, number>();
  if (shelfIds.length) {
    const [stock, reserved, claimRows] = await Promise.all([
      prisma.productVariant.findMany({ where: { id: { in: shelfIds } }, select: { id: true, stock: true } }),
      reservedNotDispatched(prisma, shelfIds),
      prisma.orderItem.findMany({
        where: { variantId: { in: shelfIds }, order: { deletedAt: null, status: { in: [...ON_SHELF_STATUSES] } } },
        select: { id: true, variantId: true, quantity: true, restockedQuantity: true, order: { select: { id: true, status: true, createdAt: true, holdUntil: true } } },
      }),
    ]);
    const claimOrderIds = [...new Set(claimRows.map((r) => r.order.id))];
    const printed = new Set(
      (await prisma.printRunItem.findMany({ where: { kind: "COURIER_LABEL", orderId: { in: claimOrderIds } }, select: { orderId: true }, distinct: ["orderId"] }))
        .map((r) => r.orderId),
    );
    const onShelf = new Map(stock.map((v) => [v.id, v.stock + (reserved.get(v.id) ?? 0)]));
    const claims: ShelfClaim[] = claimRows
      .filter((r) => r.quantity - r.restockedQuantity > 0)
      .map((r) => ({
        orderId: r.order.id,
        orderItemId: r.id,
        variantId: r.variantId,
        units: r.quantity - r.restockedQuantity,
        printed: printed.has(r.order.id),
        status: r.order.status,
        placedAt: r.order.createdAt,
        held: Boolean(r.order.holdUntil && r.order.holdUntil > now),
      }));
    for (const [id, n] of coverClaims(onShelf, claims)) have.set(id, n);
  }
  if (fillIds.length) for (const l of await waitingLines(prisma, fillIds)) have.set(l.orderItemId, l.filled);

  const orders: Record<string, OrderPrintReadiness> = {};
  const short = new Map<string, PrintShortage>();
  for (const o of asked) {
    const missing: PrintMissingLine[] = [];
    if (onShelfStatus(o.status)) {
      for (const i of o.items) {
        const want = i.quantity - i.restockedQuantity;
        if (want <= 0 || !tracked(i)) continue;
        const got = have.get(i.id) ?? 0;
        if (got >= want) continue;
        missing.push({ orderItemId: i.id, variantId: i.variantId, product: i.productNameSnapshot, color: i.colorSnapshot, size: i.sizeSnapshot, want, have: got });
      }
    }
    const state = readinessState({ status: o.status, holdUntil: o.holdUntil, missing: missing.length }, now);
    orders[o.id] = { state, missing };
    for (const m of missing) {
      const s = short.get(m.variantId) ?? { variantId: m.variantId, product: m.product, color: m.color, size: m.size, short: 0, orders: 0 };
      s.short += m.want - m.have;
      s.orders += 1;
      short.set(m.variantId, s);
    }
  }
  const shortages = [...short.values()].sort((a, b) => b.short - a.short || a.product.localeCompare(b.product) || a.color.localeCompare(b.color) || a.size.localeCompare(b.size));
  return { orders, shortages };
}
