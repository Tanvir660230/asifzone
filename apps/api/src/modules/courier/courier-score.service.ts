/**
 * Steadfast fraud_check answers, kept by phone (2026-12-08, the Courier record card). Every check — at checkout, the
 * admin's "Check score", an incomplete order, the Tahafi chat app — goes through scorePhone, so each one is stored once
 * in CourierScoreCheck (the trend, and phones with no Customer row) and, when the phone has a customer, as that
 * customer's latest score (Customer.delivery*, what the order lists read). Nothing here decides anything by itself.
 */
import { Prisma } from "@prisma/client";
import { normalizeBdPhone, parseFraudCategories, parseOtherCourierRecords, type CourierCheckPoint, type DeliveryScore, type OtherCourierRecord } from "@clothing-brand/shared";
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

/** How long a stored other-couriers answer is reused: one with parcels for 3 days (the plan has a daily search limit),
 * an empty one for 6 hours only, since "empty" is also what the service says when a courier was not looked up. */
const HOUR_MS = 3_600_000;
const OTHER_COURIERS_FRESH_MS = 72 * HOUR_MS;
const OTHER_COURIERS_EMPTY_FRESH_MS = OTHER_COURIERS_FRESH_MS / 12;

/** The other couriers' parcels for a phone: the stored answer while fresh, else one look-up. null = not known (no key,
 * or no answer) — the caller then keeps whatever was stored before. Never throws. */
export async function otherCouriersForPhone(phone: string, now = new Date()): Promise<OtherCourierRecord[] | null> {
  const courier = getProviders().courier;
  if (!courier.otherCouriersReady()) return null;
  const last = await prisma.courierScoreCheck.findFirst({
    where: { phone, otherCouriers: { not: Prisma.DbNull } },
    orderBy: { checkedAt: "desc" },
    select: { otherCouriers: true, checkedAt: true },
  });
  if (last) {
    const stored = parseOtherCourierRecords(last.otherCouriers);
    const age = now.getTime() - last.checkedAt.getTime();
    if (age < (stored.length ? OTHER_COURIERS_FRESH_MS : OTHER_COURIERS_EMPTY_FRESH_MS)) return stored;
    const fetched = await courier.otherCouriers(phone);
    // A blank answer never wipes parcels the service reported before.
    return fetched === null || (fetched.length === 0 && stored.length > 0) ? stored : fetched;
  }
  return courier.otherCouriers(phone);
}

/** One Steadfast call for a phone, stored. `customerId`: also kept on that customer. Throws when Steadfast fails. */
export async function scorePhone(rawPhone: string, opts: { source: CourierCheckSource; customerId?: string | null }): Promise<SteadfastFraudCheck & { checkedAt: Date; otherCouriers: OtherCourierRecord[] }> {
  const phone = normalizeBdPhone(rawPhone);
  const [result, others] = await Promise.all([getProviders().courier.deliveryScore(phone), otherCouriersForPhone(phone)]);
  const checkedAt = new Date();
  const otherJson = others === null ? undefined : (others as unknown as Prisma.InputJsonValue);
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
        otherCouriers: otherJson,
        source: opts.source,
        checkedAt,
      },
    }),
    ...(opts.customerId ? [prisma.customer.update({ where: { id: opts.customerId }, data: { ...customerScoreData(result, checkedAt), deliveryOtherCouriers: otherJson } })] : []),
  ]);
  return { ...result, checkedAt, otherCouriers: others ?? [] };
}

const STORED_SCORE = {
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
  deliveryOtherCouriers: true,
  deliveryScoreCheckedAt: true,
} as const satisfies Prisma.CustomerSelect;

type StoredScore = Prisma.CustomerGetPayload<{ select: typeof STORED_SCORE }>;

/** A customer record's own stored score (checks from before CourierScoreCheck existed live only here). */
function storedScore(c: StoredScore): DeliveryScore | null {
  if (!c.deliveryScoreCheckedAt) return null;
  return {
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
    otherCouriers: parseOtherCourierRecords(c.deliveryOtherCouriers),
    checkedAt: c.deliveryScoreCheckedAt.toISOString(),
  };
}

/**
 * The courier record of a phone, the one every page shows (2026-12-28): the newest stored check of the number, whichever
 * customer record, order or incomplete order it sits on — so the order list, the order page, the customer page, the
 * Incomplete list and the call card cannot disagree. The other couriers' parcels come from the newest check that looked
 * them up (a later check without that look-up does not hide them). Keyed by the normalised number; only reads what
 * scorePhone stored, never calls a courier.
 */
export async function courierRecordsByPhone(rawPhones: string[]): Promise<Map<string, DeliveryScore>> {
  const records = new Map<string, DeliveryScore>();
  const phones = Array.from(new Set(rawPhones.filter(Boolean).map(normalizeBdPhone)));
  if (phones.length === 0) return records;

  const byPhone = { in: phones };
  const [checks, others, customers] = await Promise.all([
    prisma.courierScoreCheck.findMany({ where: { phone: { in: phones } }, orderBy: [{ phone: "asc" }, { checkedAt: "desc" }], distinct: ["phone"] }),
    prisma.courierScoreCheck.findMany({
      where: { phone: { in: phones }, otherCouriers: { not: Prisma.DbNull } },
      orderBy: [{ phone: "asc" }, { checkedAt: "desc" }],
      distinct: ["phone"],
      select: { phone: true, otherCouriers: true },
    }),
    // A courier record belongs to the number, whoever holds it: verified owners and unverified records are both read,
    // each stated (as the call card does), and the newest check among them is used.
    Promise.all([
      prisma.customer.findMany({ where: { phone: byPhone, phoneVerifiedAt: { not: null }, deliveryScoreCheckedAt: { not: null } }, select: { phone: true, ...STORED_SCORE } }),
      prisma.customer.findMany({ where: { phone: byPhone, phoneVerifiedAt: null, deliveryScoreCheckedAt: { not: null } }, select: { phone: true, ...STORED_SCORE } }),
    ]).then(([verified, unverified]) =>
      [...verified, ...unverified].sort((x, y) => (y.deliveryScoreCheckedAt?.getTime() ?? 0) - (x.deliveryScoreCheckedAt?.getTime() ?? 0)),
    ),
  ]);

  // Oldest source first, so a newer one replaces it: a customer record's own score, then the phone's checks.
  for (const c of customers) {
    const score = storedScore(c);
    if (c.phone && score && !records.has(normalizeBdPhone(c.phone))) records.set(normalizeBdPhone(c.phone), score);
  }
  const knownOthers = new Map(others.map((o) => [o.phone, parseOtherCourierRecords(o.otherCouriers)]));
  for (const c of checks) {
    const before = records.get(c.phone);
    if (before && before.checkedAt > c.checkedAt.toISOString()) continue;
    records.set(c.phone, {
      successRate: c.successRate,
      totalParcels: c.totalParcels,
      successParcels: c.deliveredCount,
      cancelledParcels: c.cancelledCount,
      cancellationRate: c.cancellationRate,
      volumeRange: c.volumeRange,
      fraudReports: c.fraudReports,
      returnRate: c.returnRate,
      doubtfulReports: c.doubtfulReports,
      fraudCategories: parseFraudCategories(c.fraudCategories),
      otherCouriers: knownOthers.get(c.phone) ?? before?.otherCouriers ?? [],
      checkedAt: c.checkedAt.toISOString(),
    });
  }
  // A record that came from a customer row still gets the other couriers a check found.
  for (const [phone, record] of records) {
    if (!record.otherCouriers?.length && knownOthers.get(phone)?.length) records.set(phone, { ...record, otherCouriers: knownOthers.get(phone) });
  }
  return records;
}

/** One phone's record, or null when it was never checked. */
export async function courierRecordForPhone(rawPhone: string): Promise<DeliveryScore | null> {
  return (await courierRecordsByPhone([rawPhone])).get(normalizeBdPhone(rawPhone)) ?? null;
}

/** The courier record of each customer's phone (the order list badge, the order page, the customer page) — one read for
 * a page of ids. Customers who share a number share its record; a customer whose number has no stored check keeps the
 * score stored on their own record. Never calls a courier. */
export async function deliveryScoresByCustomerId(customerIds: string[]) {
  const scores = new Map<string, DeliveryScore>();
  const uniqueIds = Array.from(new Set(customerIds));
  if (uniqueIds.length === 0) return scores;

  const customers = await prisma.customer.findMany({ where: { id: { in: uniqueIds } }, select: { id: true, phone: true, ...STORED_SCORE } });
  const byPhone = await courierRecordsByPhone(customers.map((c) => c.phone ?? ""));
  for (const c of customers) {
    const score = (c.phone ? byPhone.get(normalizeBdPhone(c.phone)) : undefined) ?? storedScore(c);
    if (score) scores.set(c.id, score);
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
