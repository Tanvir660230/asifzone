import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { logger } from "../../lib/observability/logger";
import { captureError } from "../../lib/observability/error-capture";
import { getTimezone } from "../../domain/config/commerce-settings";
import { missedCallsToReturn } from "./call-followups.service";

/**
 * A customer who rang and has waited 15 minutes with nobody calling back (and nobody holding the number) gets one bell
 * entry — "Waiting 15 min for a call back" — so the owner and staff see it before the customer gives up. Once per
 * number per 3 hours, in shop hours only; rings older than an hour are left to the Call back list.
 */

export const OVERDUE_AFTER_MS = 15 * 60_000;
const OVERDUE_UNTIL_MS = 60 * 60_000;
const AGAIN_AFTER_MS = 3 * 3_600_000;
const OPEN_FROM_MIN = 9 * 60;
const OPEN_UNTIL_MIN = 22 * 60;

function minutesOfDay(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return n("hour") * 60 + n("minute");
}

export async function noteOverdueCallbacks(now = new Date()): Promise<number> {
  const minute = minutesOfDay(now, await getTimezone());
  if (minute < OPEN_FROM_MIN || minute >= OPEN_UNTIL_MIN) return 0;
  const waiting = (await missedCallsToReturn(now)).filter((m) => {
    const waited = now.getTime() - new Date(m.firstRangAt).getTime();
    return !m.claimedBy && waited >= OVERDUE_AFTER_MS && waited < OVERDUE_UNTIL_MS;
  });
  let noted = 0;
  for (const m of waiting) {
    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`callback-overdue:${m.phone}`}))`;
      const recent = await tx.notification.findFirst({
        where: { type: "order.callback_overdue", body: { contains: m.phone }, createdAt: { gt: new Date(now.getTime() - AGAIN_AFTER_MS) } },
        select: { id: true },
      });
      if (recent) return false;
      const mins = Math.floor((now.getTime() - new Date(m.firstRangAt).getTime()) / 60_000);
      await tx.notification.create({
        data: {
          type: "order.callback_overdue",
          title: `${m.customerName ?? m.phone} is waiting for a call back`,
          body: `${m.phone} · rang ${mins} min ago${m.rings > 1 ? `, ${m.rings} times` : ""}${m.orderNumber ? ` · order ${m.orderNumber}` : ""}`,
          link: `/admin/orders/calls?number=${encodeURIComponent(m.phone)}`,
          createdAt: now,
        },
      });
      return true;
    });
    if (created) noted++;
  }
  return noted;
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

export function startCallbackOverdue(): void {
  if (env.nodeEnv === "test" || timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    noteOverdueCallbacks()
      .then((n) => {
        if (n > 0) logger.info(`[calls] ${n} call backs overdue`);
      })
      .catch((err) => captureError(err, { msg: "[calls] overdue call-back check failed:" }))
      .finally(() => {
        running = false;
      });
  }, 60_000);
  timer.unref();
}

export function stopCallbackOverdue(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
