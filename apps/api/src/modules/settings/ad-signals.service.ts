import { prisma } from "../../config/prisma";
import { purchaseTiming, type PurchaseTiming } from "../../lib/meta/confirmed-purchase";
import { getProviders } from "../../providers/registry";

/**
 * Settings › Ads & tracking: when a website order counts as a purchase for Meta and TikTok, with what each choice would
 * have reported over the last week, so the owner picks with the store's own numbers in front of them.
 */
export interface AdSignalsView {
  timing: PurchaseTiming;
  /** Which platforms get the server-side Purchase at all. */
  sending: { meta: boolean; tiktok: boolean };
  week: {
    days: number;
    /** Website orders placed (the ones an ad click can be credited for). */
    placed: number;
    /** Of those, the ones that were confirmed (later cancellations included: their Purchase had been sent). */
    confirmed: number;
    /** Cancelled before anyone confirmed them. */
    cancelled: number;
    /** Still pending. */
    waiting: number;
    /** Half of the confirms came within this many minutes of the order; null when nothing was confirmed. */
    typicalWaitMinutes: number | null;
    /** A tenth of the confirms took longer than this. */
    slowWaitMinutes: number | null;
  };
}

const DAYS = 7;

function at(sorted: number[], share: number): number | null {
  if (sorted.length === 0) return null;
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * share))]!);
}

export async function getAdSignals(now = new Date()): Promise<AdSignalsView> {
  const since = new Date(now.getTime() - DAYS * 24 * 60 * 60 * 1000);
  const orders = await prisma.order.findMany({
    where: { createdAt: { gte: since, lte: now }, attribution: { isNot: null } },
    select: { id: true, status: true, createdAt: true },
  });
  const confirms = await prisma.orderStatusHistory.findMany({
    where: { orderId: { in: orders.map((o) => o.id) }, status: { notIn: ["PENDING", "CANCELLED"] } },
    select: { orderId: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const firstConfirm = new Map<string, Date>();
  for (const c of confirms) if (!firstConfirm.has(c.orderId)) firstConfirm.set(c.orderId, c.createdAt);

  const waits: number[] = [];
  let cancelled = 0;
  let waiting = 0;
  for (const o of orders) {
    const confirmedAt = firstConfirm.get(o.id);
    if (confirmedAt) waits.push(Math.max(0, (confirmedAt.getTime() - o.createdAt.getTime()) / 60000));
    else if (o.status === "CANCELLED") cancelled += 1;
    else if (o.status === "PENDING") waiting += 1;
  }
  waits.sort((a, b) => a - b);

  const providers = getProviders();
  return {
    timing: purchaseTiming(),
    sending: { meta: providers.serverEvents.enabled(), tiktok: providers.tiktokServerEvents.enabled() },
    week: { days: DAYS, placed: orders.length, confirmed: waits.length, cancelled, waiting, typicalWaitMinutes: at(waits, 0.5), slowWaitMinutes: at(waits, 0.9) },
  };
}
