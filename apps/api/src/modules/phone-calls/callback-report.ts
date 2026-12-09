import type { CallbackReport } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";

/**
 * How fast missed calls get called back (Calls page, 2026-12-09 plan, PR 6) — for the owner, not a leaderboard on the
 * floor. A case is a number that rang unanswered: from its first unanswered ring until the first contact after it (an
 * outgoing call, or the customer ringing again and someone picking up). Rings in between are the same case.
 */

export interface ReportRing {
  phone: string;
  startedAt: Date;
  /** Taken off the call-back list ("no need to call"). */
  dismissed: boolean;
}
export interface ReportContact {
  phone: string;
  startedAt: Date;
  direction: "IN" | "OUT";
  answered: boolean;
  adminId: string | null;
  adminName: string | null;
}

const MIN = 60_000;
const FAST_MIN = 30;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2);
}

/** Pure: rings and contacts of the period → the report. */
export function buildCallbackReport(rings: ReportRing[], contacts: ReportContact[], days: number): CallbackReport {
  type Event = { at: number; ring?: ReportRing; contact?: ReportContact };
  const byPhone = new Map<string, Event[]>();
  for (const r of rings) byPhone.set(r.phone, [...(byPhone.get(r.phone) ?? []), { at: r.startedAt.getTime(), ring: r }]);
  for (const c of contacts) {
    const list = byPhone.get(c.phone);
    if (list) list.push({ at: c.startedAt.getTime(), contact: c });
  }

  let missed = 0;
  let theyGotThrough = 0;
  let dismissed = 0;
  let waiting = 0;
  const waits: number[] = [];
  const perAdmin = new Map<string, { name: string; waits: number[] }>();
  for (const events of byPhone.values()) {
    // A contact and a ring at the same moment: the contact first, so it never closes the ring it coincides with.
    events.sort((a, b) => a.at - b.at || (a.contact ? -1 : 1));
    let open: { first: number; dismissed: boolean } | null = null;
    for (const e of events) {
      if (e.ring) {
        if (!open) {
          open = { first: e.at, dismissed: e.ring.dismissed };
          missed += 1;
        } else open.dismissed ||= e.ring.dismissed;
        continue;
      }
      const c = e.contact!;
      if (!open || (c.direction === "IN" && !c.answered)) continue;
      if (c.direction === "OUT") {
        const wait = (e.at - open.first) / MIN;
        waits.push(wait);
        if (c.adminId) {
          const a = perAdmin.get(c.adminId) ?? { name: c.adminName ?? "Someone", waits: [] };
          a.waits.push(wait);
          perAdmin.set(c.adminId, a);
        }
      } else theyGotThrough += 1;
      open = null;
    }
    if (open) {
      if (open.dismissed) dismissed += 1;
      else waiting += 1;
    }
  }

  return {
    days,
    missed,
    calledBack: waits.length,
    within30m: waits.filter((w) => w <= FAST_MIN).length,
    medianWaitMinutes: median(waits),
    theyGotThrough,
    dismissed,
    waiting,
    byAdmin: [...perAdmin.entries()]
      .map(([adminId, a]) => ({ adminId, name: a.name, calledBack: a.waits.length, medianWaitMinutes: median(a.waits)! }))
      .sort((x, y) => y.calledBack - x.calledBack || x.name.localeCompare(y.name)),
  };
}

/** The last `days` days: rings that began a case in the period, and every contact with those numbers since. */
export async function callbackReport(days: number, now: Date = new Date()): Promise<CallbackReport> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const missed = await prisma.phoneCall.findMany({
    where: { direction: "IN", result: "MISSED", startedAt: { gte: since, lte: now } },
    select: { phone: true, startedAt: true, callbackClosedAt: true },
  });
  if (missed.length === 0) return buildCallbackReport([], [], days);
  const contacts = await prisma.phoneCall.findMany({
    where: { phone: { in: [...new Set(missed.map((m) => m.phone))] }, startedAt: { gte: since, lte: now }, OR: [{ direction: "OUT" }, { result: { in: ["ANSWERED", "ELSEWHERE"] } }] },
    select: { phone: true, startedAt: true, direction: true, result: true, adminId: true, admin: { select: { name: true } } },
  });
  return buildCallbackReport(
    missed.map((m) => ({ phone: m.phone, startedAt: m.startedAt, dismissed: Boolean(m.callbackClosedAt) })),
    contacts.map((c) => ({
      phone: c.phone,
      startedAt: c.startedAt,
      direction: c.direction as "IN" | "OUT",
      answered: c.result === "ANSWERED" || c.result === "ELSEWHERE",
      adminId: c.adminId,
      adminName: c.admin?.name ?? null,
    })),
    days,
  );
}
