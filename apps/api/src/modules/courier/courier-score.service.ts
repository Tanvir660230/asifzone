/**
 * Steadfast fraud_check answers, kept by phone (2026-12-08, the Courier record card). Every check — at checkout, the
 * admin's "Check score", an incomplete order, the Tahafi chat app — goes through scorePhone, so each one is stored once
 * in CourierScoreCheck (the trend, and phones with no Customer row) and, when the phone has a customer, as that
 * customer's latest score (Customer.delivery*, what the order lists read). Nothing here decides anything by itself.
 */
import type { Prisma } from "@prisma/client";
import { normalizeBdPhone, parseFraudCategories, type CourierCheckPoint, type DeliveryScore } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getProviders } from "../../providers/registry";
import type { SteadfastFraudCheck } from "../../providers/capabilities";

export type CourierCheckSource = "checkout" | "admin" | "lead" | "chat_app";

/** The Customer columns for one answer. Exact counts when Steadfast gave them, else cleared (no stale numbers). */
export function customerScoreData(r: SteadfastFraudCheck, at: Date) {
  return {
    deliveryTotalParcels: r.totalParcels,
    deliverySuccessParcels: r.deliveredCount,
    deliveryCancelledParcels: r.cancelledCount,
    deliverySuccessRate: r.successRate,
    deliveryCancellationRate: r.cancellationRate,
    deliveryReturnRate: r.returnRate,
    deliveryVolumeRange: r.volumeRange,
    deliveryFraudReports: r.fraudReports,
    deliveryDoubtfulReports: r.doubtfulReports,
    deliveryFraudCategories: r.fraudCategories as unknown as Prisma.InputJsonValue,
    deliveryScoreCheckedAt: at,
  } satisfies Prisma.CustomerUpdateInput;
}

/** One Steadfast call for a phone, stored. `customerId`: also kept on that customer. Throws when Steadfast fails. */
export async function scorePhone(rawPhone: string, opts: { source: CourierCheckSource; customerId?: string | null }): Promise<SteadfastFraudCheck & { checkedAt: Date }> {
  const phone = normalizeBdPhone(rawPhone);
  const result = await getProviders().courier.deliveryScore(phone);
  const checkedAt = new Date();
  await prisma.$transaction([
    prisma.courierScoreCheck.create({
      data: {
        phone,
        successRate: result.successRate,
        cancellationRate: result.cancellationRate,
        returnRate: result.returnRate,
        deliveredCount: result.deliveredCount,
        cancelledCount: result.cancelledCount,
        totalParcels: result.totalParcels,
        volumeRange: result.volumeRange,
        fraudReports: result.fraudReports,
        doubtfulReports: result.doubtfulReports,
        fraudCategories: result.fraudCategories as unknown as Prisma.InputJsonValue,
        source: opts.source,
        checkedAt,
      },
    }),
    ...(opts.customerId ? [prisma.customer.update({ where: { id: opts.customerId }, data: customerScoreData(result, checkedAt) })] : []),
  ]);
  return { ...result, checkedAt };
}

/** Customers' latest stored scores (the order list badge, the order page, the customer page) — one query for a page of
 * ids. Only reads what scorePhone stored; never calls Steadfast. */
export async function deliveryScoresByCustomerId(customerIds: string[]) {
  const scores = new Map<string, DeliveryScore>();
  const uniqueIds = Array.from(new Set(customerIds));
  if (uniqueIds.length === 0) return scores;

  const customers = await prisma.customer.findMany({
    where: { id: { in: uniqueIds }, deliveryScoreCheckedAt: { not: null } },
    select: {
      id: true,
      deliverySuccessRate: true,
      deliveryTotalParcels: true,
      deliverySuccessParcels: true,
      deliveryCancelledParcels: true,
      deliveryCancellationRate: true,
      deliveryVolumeRange: true,
      deliveryFraudReports: true,
      deliveryReturnRate: true,
      deliveryDoubtfulReports: true,
      deliveryFraudCategories: true,
      deliveryScoreCheckedAt: true,
    },
  });

  for (const c of customers) {
    scores.set(c.id, {
      successRate: c.deliverySuccessRate,
      totalParcels: c.deliveryTotalParcels ?? 0,
      successParcels: c.deliverySuccessParcels,
      cancelledParcels: c.deliveryCancelledParcels,
      cancellationRate: c.deliveryCancellationRate,
      volumeRange: c.deliveryVolumeRange,
      fraudReports: c.deliveryFraudReports,
      returnRate: c.deliveryReturnRate,
      doubtfulReports: c.deliveryDoubtfulReports,
      fraudCategories: parseFraudCategories(c.deliveryFraudCategories),
      checkedAt: c.deliveryScoreCheckedAt!.toISOString(),
    });
  }

  return scores;
}

/** A phone's checks for the card's trend, newest first. */
export async function courierCheckPoints(rawPhone: string, take = 12): Promise<CourierCheckPoint[]> {
  return (await courierChecksForPhone(rawPhone, take)).map((c) => ({
    successRate: c.successRate,
    totalParcels: c.totalParcels,
    fraudReports: c.fraudReports,
    checkedAt: c.checkedAt.toISOString(),
  }));
}

/** A phone's checks, newest first (the card's trend). */
export function courierChecksForPhone(rawPhone: string, take = 12) {
  return prisma.courierScoreCheck.findMany({
    where: { phone: normalizeBdPhone(rawPhone) },
    orderBy: { checkedAt: "desc" },
    take,
    select: { successRate: true, totalParcels: true, deliveredCount: true, cancelledCount: true, fraudReports: true, source: true, checkedAt: true },
  });
}
