import type { MissedCallEntry } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";

/**
 * After a call (2026-12-03 plan, PR 4): the call-back list of numbers nobody reached, and the line staff write about
 * what was said. Nothing here changes an order.
 */

/** How far back an unanswered ring still asks for a call back. */
export const MISSED_WINDOW_MS = 3 * 86_400_000;
/** Every browser on a shared line logs the same ring: rings closer than this are one ring. */
const SAME_RING_MS = 3 * 60_000;
const MAX_ITEMS = 50;

/**
 * Numbers that rang unanswered in the last 3 days with no contact since — no outgoing call to them and no answered
 * incoming call after the ring. Newest ring first, with the customer and their latest order when known.
 */
export async function missedCallsToReturn(now: Date = new Date()): Promise<MissedCallEntry[]> {
  const since = new Date(now.getTime() - MISSED_WINDOW_MS);
  const missed = await prisma.phoneCall.findMany({
    where: { direction: "IN", result: "MISSED", startedAt: { gte: since } },
    orderBy: { startedAt: "asc" },
    select: { phone: true, startedAt: true },
  });
  if (missed.length === 0) return [];
  const phones = [...new Set(missed.map((m) => m.phone))];

  const [contacts, orders] = await Promise.all([
    prisma.phoneCall.findMany({
      where: { phone: { in: phones }, startedAt: { gte: since }, OR: [{ direction: "OUT" }, { result: { in: ["ANSWERED", "ELSEWHERE"] } }] },
      select: { phone: true, startedAt: true },
    }),
    prisma.order.findMany({
      where: { deletedAt: null, OR: [{ customerPhone: { in: phones } }, { altPhone: { in: phones } }] },
      orderBy: { createdAt: "desc" },
      take: phones.length * 5,
      select: { id: true, orderNumber: true, status: true, customerName: true, customerPhone: true, altPhone: true },
    }),
  ]);

  const lastContact = new Map<string, number>();
  for (const c of contacts) lastContact.set(c.phone, Math.max(lastContact.get(c.phone) ?? 0, c.startedAt.getTime()));

  const rings = new Map<string, { last: number; count: number }>();
  for (const m of missed) {
    const at = m.startedAt.getTime();
    if (at <= (lastContact.get(m.phone) ?? 0)) continue;
    const r = rings.get(m.phone);
    if (!r) rings.set(m.phone, { last: at, count: 1 });
    else {
      if (at - r.last > SAME_RING_MS) r.count += 1;
      r.last = at;
    }
  }

  const latestOrder = new Map<string, (typeof orders)[number]>();
  for (const o of orders) {
    for (const p of [o.customerPhone, o.altPhone]) if (p && !latestOrder.has(p)) latestOrder.set(p, o);
  }

  return [...rings.entries()]
    .sort((a, b) => b[1].last - a[1].last)
    .slice(0, MAX_ITEMS)
    .map(([phone, r]) => {
      const o = latestOrder.get(phone);
      return {
        phone,
        lastRangAt: new Date(r.last).toISOString(),
        rings: r.count,
        customerName: o?.customerName ?? null,
        orderId: o?.id ?? null,
        orderNumber: o?.orderNumber ?? null,
        orderStatus: o?.status ?? null,
      };
    });
}

/** The person on the call writes (or clears) what was said. Only their own call. */
export async function setPhoneCallNote(id: string, adminId: string, note: string): Promise<void> {
  const row = await prisma.phoneCall.findUnique({ where: { id }, select: { adminId: true } });
  if (!row) throw AppError.notFound("Call not found");
  if (row.adminId !== adminId) throw AppError.forbidden("Only the person on the call can write its note");
  await prisma.phoneCall.update({ where: { id }, data: { note: note.trim() || null } });
}
