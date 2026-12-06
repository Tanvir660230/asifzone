/**
 * A cash-on-delivery parcel delivered for less than the order says (docs/PAYMENT_LEDGER.md §5d).
 *
 * The COD is often cut on the way: a price agreed at the door, an exchange, a refused item. What Steadfast says it is
 * (§5c, `Order.courierCodNow`) decides what is booked when the parcel is delivered, never the order's total by itself. The
 * rest waits for a person — less money is not always a discount — who says once what it was:
 *   AGREED_PRICE       the price was lowered: the total comes down by the shortfall (price adjustment), so the sale is
 *                      what was collected;
 *   STILL_OWED         the customer still owes it: the total stays and the balance is due;
 *   COLLECTED_IN_FULL  Steadfast's figure is wrong: the rest is recorded as courier cash by that person;
 *   REFUSED            the customer did not take the goods (only the delivery charge came in): the order is returned —
 *                      its units come back when the parcel is received — and what was collected is the return charge.
 * Owner rule (2026-12-01): a lower figure that is a real price is agreed by itself on delivery (markDoorShortfall); only a
 * likely refusal, or one a payout disagrees with, waits here for a person.
 * Only the system's own payment row is ever replaced (voided, kept for the record); money a person recorded never is.
 */
import { Prisma } from "@prisma/client";
import { doorCollectionLooksRefused, type DoorShortfallInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { getCurrency } from "../config/commerce-settings";
// Called only inside functions, never at load: the import cycle through order.service is harmless.
import { applyOrderTransition, runTransitionSideEffects, type OrderTransitionOutcome } from "../../modules/orders/order.service";
import { courierPaidOutFor, markCourierCashAsReturnCharge, markDoorShortfall, recordCourierCashByStaff, refreshPaymentStatus, setSystemCourierCash } from "./payment-ledger.service";

type Tx = Prisma.TransactionClient;
const D = Prisma.Decimal;

interface Locked {
  id: string;
  status: string;
  paymentMethod: string;
  total: Prisma.Decimal;
  deletedAt: Date | null;
  courierCodNow: Prisma.Decimal | null;
  doorShortfallAt: Date | null;
  doorDecision: string | null;
}

async function lock(tx: Tx, orderId: string): Promise<Locked> {
  const [row] = await tx.$queryRaw<Locked[]>`
    SELECT id, status::text AS status, "paymentMethod"::text AS "paymentMethod", total, "deletedAt", "courierCodNow", "doorShortfallAt", "doorDecision"
    FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  if (!row) throw AppError.notFound("Order not found");
  return row;
}

/** What the courier was to collect: the order's total less what was paid other than through the courier. */
async function expectedCod(tx: Tx | typeof prisma, order: { id: string; total: Prisma.Decimal }) {
  const other = await tx.payment.aggregate({ where: { orderId: order.id, status: "SUCCEEDED", purpose: "ORDER", provider: { not: "COD" } }, _sum: { amount: true } });
  return Prisma.Decimal.max(new D(0), order.total.minus(other._sum.amount ?? 0));
}

/** What the courier collected, as far as Steadfast says: below the expected cash → that figure, else null (nothing short). */
export async function knownCollection(tx: Tx, order: { id: string; total: Prisma.Decimal; courierCodNow: Prisma.Decimal | null }): Promise<Prisma.Decimal | null> {
  if (order.courierCodNow === null) return null;
  return order.courierCodNow.lt(await expectedCod(tx, order)) ? order.courierCodNow : null;
}

/** Steadfast says less was collected on a DELIVERED order than was booked for it: books what was collected and marks the
 * order as waiting for a decision. Nothing on an order already decided, in Trash, or whose cash a person recorded. Safe to
 * call any number of times. */
export async function applyDoorCollection(orderId: string): Promise<boolean> {
  const currency = await getCurrency();
  return prisma.$transaction(async (tx) => {
    const order = await lock(tx, orderId);
    if (order.status !== "DELIVERED" || order.paymentMethod !== "COD" || order.deletedAt || order.doorDecision) return false;
    const expected = await expectedCod(tx, order);
    const collected = await knownCollection(tx, order);
    if (collected === null) {
      // Steadfast put the amount back up: what was booked short is booked in full again, nothing to decide.
      if (!order.doorShortfallAt || !(await setSystemCourierCash(tx, orderId, expected, `Steadfast changed it back to ${currency} ${expected.toFixed(2)}`))) return false;
      await tx.order.update({
        where: { id: orderId },
        data: { doorShortfallAt: null, statusHistory: { create: { status: "DELIVERED", note: `Steadfast now says ${currency} ${expected.toFixed(2)} was collected — booked in full` } } },
      });
      await refreshPaymentStatus(tx, orderId, currency);
      return true;
    }
    const changed = await setSystemCourierCash(tx, orderId, collected, `Steadfast collected ${currency} ${collected.toFixed(2)}, not ${currency} ${expected.toFixed(2)}`);
    if (!changed) return false;
    await markDoorShortfall(tx, order, expected, collected, currency);
    await refreshPaymentStatus(tx, orderId, currency);
    return true;
  });
}

export interface DoorShortfall {
  orderId: string;
  orderNumber: string;
  customerName: string;
  deliveredAt: Date;
  expected: number;
  collected: number;
  shortfall: number;
  /** Whether the order already books what was collected (false: an older order, still booked in full). */
  recorded: boolean;
  /** What a posted payout paid for it, when one names it. */
  paidOut: number | null;
  /** The order's delivery charge. */
  deliveryCharge: number;
  /** Only the delivery charge (or next to nothing) came in: the customer most likely refused (doorCollectionLooksRefused). */
  looksRefused: boolean;
}

/** Delivered orders whose courier collected less than the order says, not decided yet: those marked when they were
 * delivered, and older ones whose delivery push in the webhook log carried a lower amount. Read-only. */
export async function doorShortfalls(limit = 200): Promise<DoorShortfall[]> {
  const rows = await prisma.$queryRaw<
    Array<{ id: string; orderNumber: string; customerName: string; statusChangedAt: Date; total: Prisma.Decimal; shippingFee: Prisma.Decimal; other: Prisma.Decimal; collected: Prisma.Decimal; waiting: boolean; paidOut: Prisma.Decimal | null }>
  >`
    SELECT o.id, o."orderNumber", o."customerName", o."statusChangedAt", o.total, o."shippingFee",
      COALESCE((SELECT sum(p.amount) FROM "Payment" p WHERE p."orderId" = o.id AND p.status = 'SUCCEEDED' AND p.purpose = 'ORDER' AND p.provider <> 'COD'), 0) AS other,
      COALESCE(o."courierCodNow", e."codAmount") AS collected,
      o."doorShortfallAt" IS NOT NULL AS waiting,
      (SELECT sum(l.amount) FROM "ClearingSettlementLine" l JOIN "ClearingSettlement" s ON s.id = l."settlementId" WHERE l."orderId" = o.id AND s.status = 'POSTED' AND NOT l."outsideSale") AS "paidOut"
    FROM "Order" o
    LEFT JOIN LATERAL (
      SELECT w."codAmount" FROM "CourierWebhookEvent" w
      WHERE w."consignmentId" = o."courierConsignmentId" AND w.status = 'delivered' AND w."codAmount" IS NOT NULL
      ORDER BY w."receivedAt" DESC LIMIT 1
    ) e ON true
    WHERE o.status = 'DELIVERED' AND o."paymentMethod" = 'COD' AND o."deletedAt" IS NULL AND o."doorDecision" IS NULL
      AND COALESCE(o."courierCodNow", e."codAmount") IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId" = o.id AND p.provider = 'COD' AND p.status = 'SUCCEEDED' AND p.purpose = 'ORDER' AND p."recordedByAdminId" IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId" WHERE p."orderId" = o.id)
    ORDER BY o."statusChangedAt" DESC`;
  return rows
    .map((r) => {
      const expected = Prisma.Decimal.max(new D(0), new D(r.total).minus(r.other));
      const collected = new D(r.collected);
      const deliveryCharge = Number(r.shippingFee);
      return {
        orderId: r.id, orderNumber: r.orderNumber, customerName: r.customerName, deliveredAt: r.statusChangedAt,
        expected: Number(expected), collected: Number(collected), shortfall: Number(expected.minus(collected)), recorded: r.waiting,
        paidOut: r.paidOut === null ? null : Number(r.paidOut),
        deliveryCharge,
        looksRefused: doorCollectionLooksRefused(Number(collected), Number(expected), deliveryCharge),
      };
    })
    .filter((r) => r.shortfall > 0)
    .slice(0, limit);
}

/** What was collected on an order being decided: the known fact, else the delivery push in the log, else what staff say. */
async function collectedFor(tx: Tx, order: Locked, said: number | null | undefined): Promise<Prisma.Decimal | null> {
  if (order.courierCodNow !== null) return order.courierCodNow;
  const [push] = await tx.$queryRaw<Array<{ codAmount: Prisma.Decimal }>>`
    SELECT w."codAmount" FROM "CourierWebhookEvent" w JOIN "Order" o ON o."courierConsignmentId" = w."consignmentId"
    WHERE o.id = ${order.id} AND w.status = 'delivered' AND w."codAmount" IS NOT NULL ORDER BY w."receivedAt" DESC LIMIT 1`;
  const expected = await expectedCod(tx, order);
  if (push && new D(push.codAmount).lt(expected)) return new D(push.codAmount);
  return said === null || said === undefined ? null : new D(said);
}

/** What came in on a refused parcel was the courier's charge, not the price: booked at Steadfast's figure, then re-marked
 * as the return charge — before the order is returned, so nothing reads as money owed back. Says what was booked. */
async function bookRefusal(tx: Tx, orderId: string, collected: Prisma.Decimal, expected: Prisma.Decimal, currency: string): Promise<string> {
  const t = (v: Prisma.Decimal) => `${currency} ${v.toFixed(2)}`;
  await setSystemCourierCash(tx, orderId, collected, `Steadfast collected ${t(collected)}, not ${t(expected)}`);
  const charge = await markCourierCashAsReturnCharge(tx, orderId);
  await refreshPaymentStatus(tx, orderId, currency);
  return charge.gt(0) ? `the customer refused the parcel — ${t(charge)} kept as the return charge` : "the customer refused the parcel";
}

/**
 * A parcel the courier marked delivered is physically back — the customer never took it: refused at the door, or the
 * rider cut the COD to nothing (no commission on a return) and marked it delivered anyway. The sale is reversed as a
 * refusal: what the rider collected (often nothing) becomes the return charge, the order is RETURNED, and its units wait
 * for the receipt the caller is writing. Inside the caller's transaction; returns the transition for its side effects.
 *
 * Refused, so nothing is half-done, when: the order isn't a delivered cash-on-delivery one; a decision was already made
 * on its door collection; a person recorded its courier cash (never replaced here — change it on Payments first); or a
 * posted Steadfast payout paid a different figure than `collected`.
 */
export async function refuseDeliveredParcelInTx(
  tx: Tx,
  orderId: string,
  input: { collected: number; note: string },
  adminId: string,
  currency: string,
): Promise<OrderTransitionOutcome> {
  const t = (v: Prisma.Decimal) => `${currency} ${v.toFixed(2)}`;
  const order = await lock(tx, orderId);
  if (order.deletedAt) throw AppError.conflict("Restore this order first");
  if (order.status !== "DELIVERED" || order.paymentMethod !== "COD") throw new AppError(409, "Only a delivered cash-on-delivery parcel can be marked not delivered", { code: "NOT_DELIVERED_COD" });
  if (order.doorDecision) throw new AppError(409, "What was collected on this parcel was already decided — change it on the order", { code: "ALREADY_DECIDED" });
  const expected = await expectedCod(tx, order);
  const collected = new D(input.collected);
  if (collected.gt(expected)) throw AppError.badRequest(`The rider can't have collected more than the COD (${t(expected)})`, { code: "MORE_THAN_COD" });
  const byPerson = await tx.payment.aggregate({ where: { orderId, provider: "COD", status: "SUCCEEDED", purpose: "ORDER", recordedByAdminId: { not: null } }, _sum: { amount: true } });
  if (byPerson._sum.amount?.gt(0)) {
    throw new AppError(409, `${t(byPerson._sum.amount)} of courier cash on this order was recorded by a person — void it on the order's Payments first`, { code: "MONEY_RECORDED_BY_PERSON" });
  }
  const paidOut = await courierPaidOutFor(tx, orderId);
  if (paidOut && !paidOut.equals(collected)) {
    throw new AppError(409, `Steadfast's payout paid ${t(paidOut)} for this parcel, not ${t(collected)}`, { code: "PAYOUT_DISAGREES", paidOut: Number(paidOut), claimed: Number(collected) });
  }

  const said = await bookRefusal(tx, orderId, collected, expected, currency);
  const note = input.note.trim();
  await tx.order.update({
    where: { id: orderId },
    data: {
      doorShortfallAt: null, doorDecision: "REFUSED", doorDecidedAt: new Date(), doorDecidedByAdminId: adminId,
      statusHistory: { create: { status: "DELIVERED", note: `Marked delivered, but the parcel came back: ${said} — ${note}`, changedByAdminId: adminId } },
    },
  });
  await refreshPaymentStatus(tx, orderId, currency);
  return applyOrderTransition(tx, orderId, { status: "RETURNED", note: `Not delivered — the parcel came back (${note})` }, { adminId });
}

export async function decideDoorShortfall(orderId: string, input: DoorShortfallInput, viewer: { adminId: string; permissions: readonly string[] }) {
  const { adminId } = viewer;
  // The route requires orders.adjust_price; the payment rows this writes need the payments permission too.
  if (!viewer.permissions.includes("payments.record")) throw new AppError(403, "Deciding this needs the Payments permission", { code: "MONEY_PERMISSION" });
  const note = input.note.trim();
  if (note.length < 3) throw AppError.badRequest("Say why, in a few words");
  const currency = await getCurrency();
  let outcome: OrderTransitionOutcome | null = null;
  await prisma.$transaction(async (tx) => {
    const order = await lock(tx, orderId);
    if (order.deletedAt) throw AppError.conflict("Restore this order first");
    if (order.doorDecision) throw new AppError(409, "This was already decided", { code: "ALREADY_DECIDED" });
    if (order.status !== "DELIVERED" || order.paymentMethod !== "COD") throw new AppError(409, "Only a delivered cash-on-delivery order can be short", { code: "NOT_DELIVERED_COD" });
    const expected = await expectedCod(tx, order);
    const collected = await collectedFor(tx, order, input.collected);
    if (collected === null || collected.gte(expected)) throw new AppError(409, "Nothing says the courier collected less on this order", { code: "NOT_SHORT" });
    if (input.decision === "AGREED_PRICE" && collected.lte(0)) throw new AppError(409, "Nothing was collected on this parcel, so it isn't a lower price", { code: "NOTHING_COLLECTED" });
    const shortfall = expected.minus(collected);
    const t = (v: Prisma.Decimal) => `${currency} ${v.toFixed(2)}`;

    // The courier's posted payout is what really came in: a decision against it needs looking at first.
    const paidOut = await courierPaidOutFor(tx, orderId);
    const claimed = input.decision === "COLLECTED_IN_FULL" ? expected : collected;
    if (paidOut && !paidOut.equals(claimed)) {
      throw new AppError(409, `Steadfast's payout paid ${t(paidOut)} for this parcel, not ${t(claimed)}`, { code: "PAYOUT_DISAGREES", paidOut: Number(paidOut), claimed: Number(claimed) });
    }

    let said: string;
    if (input.decision === "REFUSED") {
      said = await bookRefusal(tx, orderId, collected, expected, currency);
    } else if (input.decision === "COLLECTED_IN_FULL") {
      const have = await tx.payment.aggregate({ where: { orderId, provider: "COD", status: "SUCCEEDED", purpose: "ORDER" }, _sum: { amount: true } });
      const rest = expected.minus(have._sum.amount ?? 0);
      if (rest.gt(0)) await recordCourierCashByStaff(tx, orderId, rest, adminId);
      said = `the courier collected the full ${t(expected)}`;
    } else {
      await setSystemCourierCash(tx, orderId, collected, `Steadfast collected ${t(collected)}, not ${t(expected)}`);
      if (input.decision === "AGREED_PRICE") {
        await tx.order.update({ where: { id: orderId }, data: { priceAdjustment: { decrement: shortfall }, total: { decrement: shortfall } } });
        said = `price agreed at the door, ${t(shortfall)} less (collected ${t(collected)})`;
      } else {
        said = `${t(shortfall)} is still owed by the customer (collected ${t(collected)})`;
      }
    }
    await tx.order.update({
      where: { id: orderId },
      data: {
        doorShortfallAt: null, doorDecision: input.decision, doorDecidedAt: new Date(), doorDecidedByAdminId: adminId,
        statusHistory: { create: { status: "DELIVERED", note: `Collected less: ${said} — ${note}`, changedByAdminId: adminId } },
      },
    });
    await refreshPaymentStatus(tx, orderId, currency);
    if (input.decision === "REFUSED") {
      // Returned: its units are a decision to come back, stock waits for the parcel (receiveReturnedParcel).
      outcome = await applyOrderTransition(tx, orderId, { status: "RETURNED", note: `Refused at the door — ${note}` }, { adminId });
    }
  });
  if (outcome) await runTransitionSideEffects(outcome);
}
