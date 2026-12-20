import { businessDate, businessDayStartUtc } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { liveProvidersEnabled } from "../../lib/provider-guard";
import { logger } from "../../lib/observability/logger";
import { captureError } from "../../lib/observability/error-capture";
import { getTimezone } from "../../domain/config/commerce-settings";
import { requestPickup } from "./courier-desk.service";
import { autoPickupSettings } from "./auto-pickup-settings";

export { autoPickupSettings, type AutoPickupSettings } from "./auto-pickup-settings";

/**
 * The daily pickup, asked for by the store itself (2026-12-20). At the time set in Settings › Integrations › Steadfast,
 * on the chosen days, one pickup request goes to Steadfast for the parcels that are booked and not yet collected — the
 * same request "Call a pickup" on the Courier desk sends. It books nothing: only parcels staff already booked count.
 * No parcels (or fewer than the minimum) → no request. One a day at most; the bell says what happened.
 */

export const AUTO_PICKUP_NOTICE = "courier.pickup_auto";
/** Parcels booked late still get their rider: the request may go up to this long after the set time, never later. */
const WINDOW_MIN = 120;
/** A parcel booked longer ago than this and still not collected is a stuck one, not today's pile. */
const WAITING_MAX_AGE_MS = 5 * 86_400_000;
const WAITING_COURIER_STATUSES = ["in_review", "pending"];
const FINISHED_ORDER_STATUSES = ["DELIVERED", "PARTIALLY_DELIVERED", "CANCELLED", "REFUNDED", "RETURNED"] as const;
/** Parcels booked with Steadfast that no rider has collected yet. */
export function parcelsWaitingForPickup(now = new Date()): Promise<number> {
  return prisma.order.count({
    where: {
      courierConsignmentId: { not: null },
      courierExternal: false,
      deletedAt: null,
      status: { notIn: [...FINISHED_ORDER_STATUSES] },
      courierBookedAt: { gte: new Date(now.getTime() - WAITING_MAX_AGE_MS) },
      OR: [{ courierStatus: null }, { courierStatus: { in: WAITING_COURIER_STATUSES } }],
    },
  });
}

function minutesOfDay(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return part("hour") * 60 + part("minute");
}

export type AutoPickupResult = "off" | "not-today" | "not-time" | "done-today" | "too-few" | "requested" | "refused";

/** One step of the daily pickup. Safe to call every few minutes: it sends at most one request a day. */
export async function runAutoPickup(now = new Date()): Promise<AutoPickupResult> {
  const s = autoPickupSettings();
  if (!s.on) return "off";
  const timeZone = await getTimezone();
  const today = businessDate(now, timeZone);
  if (!s.days.includes(new Date(`${today}T00:00:00Z`).getUTCDay())) return "not-today";
  const minute = minutesOfDay(now, timeZone);
  if (minute < s.time || minute >= s.time + WINDOW_MIN) return "not-time";
  const dayStart = businessDayStartUtc(today, timeZone);

  // Today's bell entry is the claim: written under a lock before Steadfast is asked, so two processes send one request.
  const claim = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"courier-auto-pickup"}))`;
    const done = await tx.notification.findFirst({ where: { type: AUTO_PICKUP_NOTICE, createdAt: { gte: dayStart } }, select: { id: true } });
    if (done) return { state: "done-today" as const };
    const waiting = await parcelsWaitingForPickup(now);
    if (waiting < s.minParcels) return { state: "too-few" as const };
    const row = await tx.notification.create({
      data: { type: AUTO_PICKUP_NOTICE, title: `Pickup asked from Steadfast for ${waiting} parcel${waiting === 1 ? "" : "s"}`, body: "Sent automatically at the daily pickup time.", link: "/admin/orders/courier#pickup", createdAt: now },
      select: { id: true },
    });
    return { state: "claimed" as const, id: row.id, waiting };
  });
  if (claim.state !== "claimed") return claim.state;

  try {
    await requestPickup({ quantity: claim.waiting, note: s.note }, null);
    return "requested";
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    await prisma.notification.update({
      where: { id: claim.id },
      data: { title: "Today's automatic pickup was not sent", body: `${why}. ${claim.waiting} parcel${claim.waiting === 1 ? " is" : "s are"} waiting — call a pickup from the Courier desk.` },
    });
    return "refused";
  }
}

const EVERY_MS = 5 * 60_000;
let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

export function startAutoPickup(): void {
  // Tests and the e2e server (providers off) never ask Steadfast for a rider.
  if (env.nodeEnv === "test" || !liveProvidersEnabled() || timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    runAutoPickup()
      .then((r) => {
        if (r === "requested" || r === "refused") logger.info(`[auto-pickup] daily pickup ${r}`);
      })
      .catch((err) => captureError(err, { msg: "[auto-pickup] daily pickup failed:" }))
      .finally(() => {
        running = false;
      });
  }, EVERY_MS);
  timer.unref();
}

export function stopAutoPickup(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
