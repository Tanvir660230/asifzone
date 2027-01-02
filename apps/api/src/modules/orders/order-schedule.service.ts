/**
 * Scheduled orders (owner 2026-12-02): the customer wants the order on a day. It waits on hold (order-hold.service) until
 * its send morning — that day less the delivery time — then it is called and sent. This is the board behind the
 * Orders › Scheduled tab: every held order by send day, in buckets (past the send day, today, tomorrow, this week, later),
 * and the morning note of how many go out today.
 */
import {
  businessDate,
  businessDayStartUtc,
  scheduleBucket,
  shiftDay,
  type OrderHoldReason,
  type ScheduledOrder,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getTimezone } from "../../domain/config/commerce-settings";

const ON_HOLD = { deletedAt: null, holdUntil: { not: null }, status: { in: ["PENDING" as const, "CONFIRMED" as const] } };
const ITEM_WORDS_MAX = 3;

export async function listScheduledOrders(now: Date = new Date()): Promise<{ today: string; orders: ScheduledOrder[] }> {
  const timeZone = await getTimezone();
  const today = businessDate(now, timeZone);
  const rows = await prisma.order.findMany({
    where: ON_HOLD,
    orderBy: [{ holdUntil: "asc" }, { createdAt: "asc" }],
    select: {
      id: true, orderNumber: true, status: true, customerName: true, customerPhone: true, shippingDistrict: true, shippingArea: true,
      total: true, createdAt: true, holdUntil: true, holdDeliverOn: true, holdReason: true, holdReasonLabel: true, holdNote: true, holdCount: true, holdStockReleased: true,
      items: { select: { productNameSnapshot: true, sizeSnapshot: true, quantity: true }, orderBy: { id: "asc" } },
    },
  });
  const orders = rows.map((o): ScheduledOrder => {
    const sendDay = businessDate(o.holdUntil!, timeZone);
    const words = o.items.slice(0, ITEM_WORDS_MAX).map((i) => `${i.productNameSnapshot}${i.sizeSnapshot ? ` (${i.sizeSnapshot})` : ""}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`);
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status as ScheduledOrder["status"],
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      district: o.shippingDistrict,
      area: o.shippingArea,
      total: Number(o.total),
      items: o.items.length > ITEM_WORDS_MAX ? [...words, `+${o.items.length - ITEM_WORDS_MAX} more`] : words,
      sendAt: o.holdUntil!.toISOString(),
      sendDay,
      deliverOn: o.holdDeliverOn ? o.holdDeliverOn.toISOString().slice(0, 10) : null,
      reason: (o.holdReason as OrderHoldReason | null) ?? null,
      reasonLabel: o.holdReasonLabel,
      note: o.holdNote,
      holdCount: o.holdCount,
      stockReleased: o.holdStockReleased,
      bucket: scheduleBucket(sendDay, today),
      due: o.holdUntil!.getTime() <= now.getTime(),
    };
  });
  return { today, orders };
}

/** How many scheduled orders come back today (their send day is today or already past) — for the morning note. */
export async function scheduledDueToday(now: Date = new Date()): Promise<number> {
  const timeZone = await getTimezone();
  const tomorrowStart = businessDayStartUtc(shiftDay(businessDate(now, timeZone), 1), timeZone);
  return prisma.order.count({ where: { ...ON_HOLD, holdUntil: { lt: tomorrowStart } } });
}
