import type { Prisma } from "@prisma/client";
import { PARCEL_CHECK_AGAIN_HOURS, PARCEL_CHECK_LABELS, type ParcelCheckResult, type ParcelsToCheck } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { codToCollectFor } from "../../domain/payments/payment-ledger.service";
import { getSettings } from "../settings/settings.service";

/**
 * Calls > Parcels (packages/shared parcel-check.ts): shipped parcels with no result for `parcelCheckDays`, longest out
 * first. Writing an answer sets when the parcel is asked about again and leaves a line on the order's history; it never
 * changes the order's status, stock or money, and never tells the courier anything.
 */
const DEFAULT_DAYS = 3;
const MAX_ITEMS = 200;
const DAY_MS = 86_400_000;
/** The rider already reported how it ended: a call changes nothing any more. */
const RESULT_REPORTED = ["delivered_approval_pending", "partial_delivered_approval_pending", "cancelled_approval_pending", "delivered", "partial_delivered", "cancelled"];

async function checkAfterDays(): Promise<number> {
  return ((await getSettings()) as { parcelCheckDays?: number }).parcelCheckDays ?? DEFAULT_DAYS;
}

function toCheckWhere(now: Date, afterDays: number): Prisma.OrderWhereInput {
  const before = new Date(now.getTime() - afterDays * DAY_MS);
  return {
    deletedAt: null,
    status: "SHIPPED",
    courierConsignmentId: { not: null },
    AND: [
      { OR: [{ handedOverAt: { lte: before } }, { handedOverAt: null, courierBookedAt: { lte: before } }] },
      { OR: [{ courierStatus: null }, { courierStatus: { notIn: RESULT_REPORTED } }] },
      { OR: [{ parcelCheckResult: null }, { parcelCheckNextAt: { lte: now } }] },
    ],
  };
}

/** The tab's count. */
export async function countParcelsToCheck(now: Date = new Date()): Promise<number> {
  return prisma.order.count({ where: toCheckWhere(now, await checkAfterDays()) });
}

export async function parcelsToCheck(now: Date = new Date()): Promise<ParcelsToCheck> {
  const afterDays = await checkAfterDays();
  const orders = await prisma.order.findMany({
    where: toCheckWhere(now, afterDays),
    orderBy: [{ courierBookedAt: "asc" }, { id: "asc" }],
    take: MAX_ITEMS,
    select: {
      id: true, orderNumber: true, customerName: true, customerPhone: true, shippingArea: true, shippingDistrict: true, courierStatus: true, courierTrackingLink: true,
      courierCodNow: true, handedOverAt: true, courierBookedAt: true, createdAt: true, parcelCheckAt: true, parcelCheckResult: true,
      items: { select: { productNameSnapshot: true, sizeSnapshot: true, colorSnapshot: true, quantity: true } },
    },
  });
  const due = await codToCollectFor(orders.map((o) => o.id));
  const items = orders.map((o) => {
    const out = o.handedOverAt ?? o.courierBookedAt ?? o.createdAt;
    return {
      orderId: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      phone: o.customerPhone,
      place: [o.shippingArea, o.shippingDistrict].filter((v, i, all) => v && all.indexOf(v) === i).join(", "),
      items: o.items.map((i) => ({ name: i.productNameSnapshot, size: i.sizeSnapshot, color: i.colorSnapshot, quantity: i.quantity })),
      toCollect: o.courierCodNow === null ? (due.get(o.id) ?? 0) : Number(o.courierCodNow),
      outSince: out.toISOString(),
      daysOut: Math.floor((now.getTime() - out.getTime()) / DAY_MS),
      onHold: o.courierStatus === "hold",
      trackingLink: o.courierTrackingLink,
      last: o.parcelCheckAt && o.parcelCheckResult ? { at: o.parcelCheckAt.toISOString(), result: o.parcelCheckResult as ParcelCheckResult } : null,
    };
  });
  return { afterDays, items: items.sort((a, b) => a.outSince.localeCompare(b.outSince)) };
}

export async function recordParcelCheck(orderId: string, result: ParcelCheckResult, adminId: string, now: Date = new Date()): Promise<{ nextAt: string | null }> {
  const hours = PARCEL_CHECK_AGAIN_HOURS[result];
  const nextAt = hours === null ? null : new Date(now.getTime() + hours * 3_600_000);
  await prisma.$transaction(async (tx) => {
    // Guarded on Shipped: a parcel delivered or returned while the customer was on the phone needs no answer.
    const done = await tx.order.updateMany({ where: { id: orderId, deletedAt: null, status: "SHIPPED" }, data: { parcelCheckAt: now, parcelCheckResult: result, parcelCheckNextAt: nextAt } });
    if (done.count === 0) throw AppError.conflict("This parcel isn't with the courier any more. Refresh the list.");
    await tx.orderStatusHistory.create({ data: { orderId, status: "SHIPPED", changedByAdminId: adminId, note: `Asked about the parcel on the way: ${PARCEL_CHECK_LABELS[result].toLowerCase()}` } });
  });
  return { nextAt: nextAt?.toISOString() ?? null };
}
