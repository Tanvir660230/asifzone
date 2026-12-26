import { dialableNumber, orderItemLines, type MissedCallEntry } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { CALL_ITEMS } from "./caller-card.service";

/**
 * After a call (2026-12-03 plan, PR 4; Calls page 2026-12-09, PR 1): the call-back list of numbers nobody reached, who
 * is calling each back, and the line staff write about what was said. Nothing here changes an order.
 */

/** How far back an unanswered ring still asks for a call back: until someone calls back or dismisses it, at most this. */
export const MISSED_WINDOW_MS = 30 * 86_400_000;
/** "I'm calling them back" holds this long; then anyone may take the number again. */
export const CALLBACK_CLAIM_MS = 15 * 60_000;
/** Every browser on a shared line logs the same ring: rings closer than this are one ring. */
export const SAME_RING_MS = 3 * 60_000;
const MAX_ITEMS = 200;

type OpenRing = { id: string; phone: string; startedAt: Date; callbackClaimedById: string | null; callbackClaimedAt: Date | null; claimedName: string | null };

/**
 * The unanswered rings still waiting for a call back, by number: in the window, not dismissed, and after the number's
 * last contact (an outgoing call to it, or an incoming call someone answered). Oldest first.
 */
async function openRings(now: Date, phone?: string): Promise<Map<string, OpenRing[]>> {
  const since = new Date(now.getTime() - MISSED_WINDOW_MS);
  const missed = await prisma.phoneCall.findMany({
    where: { direction: "IN", result: "MISSED", startedAt: { gte: since }, callbackClosedAt: null, ...(phone ? { phone } : {}) },
    orderBy: { startedAt: "asc" },
    select: { id: true, phone: true, startedAt: true, callbackClaimedById: true, callbackClaimedAt: true, callbackClaimedBy: { select: { name: true } } },
  });
  if (missed.length === 0) return new Map();
  const phones = [...new Set(missed.map((m) => m.phone))];
  const contacts = await prisma.phoneCall.findMany({
    where: { phone: { in: phones }, startedAt: { gte: since }, OR: [{ direction: "OUT" }, { result: { in: ["ANSWERED", "ELSEWHERE"] } }] },
    select: { phone: true, startedAt: true },
  });
  const lastContact = new Map<string, number>();
  for (const c of contacts) lastContact.set(c.phone, Math.max(lastContact.get(c.phone) ?? 0, c.startedAt.getTime()));

  const open = new Map<string, OpenRing[]>();
  for (const m of missed) {
    if (m.startedAt.getTime() <= (lastContact.get(m.phone) ?? 0)) continue;
    const list = open.get(m.phone) ?? [];
    list.push({ id: m.id, phone: m.phone, startedAt: m.startedAt, callbackClaimedById: m.callbackClaimedById, callbackClaimedAt: m.callbackClaimedAt, claimedName: m.callbackClaimedBy?.name ?? null });
    open.set(m.phone, list);
  }
  return open;
}

/** The take on a number that still holds: the latest one, if it hasn't lapsed. */
function liveClaim(rings: OpenRing[], now: Date): { adminId: string; name: string; at: Date } | null {
  let best: { adminId: string; name: string; at: Date } | null = null;
  for (const r of rings) {
    if (!r.callbackClaimedById || !r.callbackClaimedAt) continue;
    if (now.getTime() - r.callbackClaimedAt.getTime() >= CALLBACK_CLAIM_MS) continue;
    if (!best || r.callbackClaimedAt > best.at) best = { adminId: r.callbackClaimedById, name: r.claimedName ?? "Someone", at: r.callbackClaimedAt };
  }
  return best;
}

/** Rings of one number, counting rings closer than SAME_RING_MS (several browsers, or redials) as one. */
function countRings(rings: OpenRing[]): number {
  let count = 0;
  let last = -Infinity;
  for (const r of rings) {
    const at = r.startedAt.getTime();
    if (at - last > SAME_RING_MS) count += 1;
    last = at;
  }
  return count;
}

/**
 * Numbers that rang unanswered in the last 30 days with no contact since and not dismissed. Newest ring first, with
 * how long they have waited, who is calling them back, and the customer and their latest order when known.
 */
/** How many numbers wait for a call back (the badge) — every one, not only the listed MAX_ITEMS. */
export async function numbersToCallBack(now: Date = new Date()): Promise<number> {
  return (await openRings(now)).size;
}

export async function missedCallsToReturn(now: Date = new Date()): Promise<MissedCallEntry[]> {
  const open = await openRings(now);
  if (open.size === 0) return [];
  const phones = [...open.keys()];
  const orders = await prisma.order.findMany({
    where: { deletedAt: null, OR: [{ customerPhone: { in: phones } }, { altPhone: { in: phones } }] },
    orderBy: { createdAt: "desc" },
    take: phones.length * 5,
    select: { id: true, orderNumber: true, status: true, customerName: true, customerPhone: true, altPhone: true, items: CALL_ITEMS },
  });
  const latestOrder = new Map<string, (typeof orders)[number]>();
  for (const o of orders) {
    for (const p of [o.customerPhone, o.altPhone]) if (p && !latestOrder.has(p)) latestOrder.set(p, o);
  }

  return [...open.entries()]
    .map(([phone, rings]) => ({ phone, rings, last: rings[rings.length - 1]!.startedAt.getTime() }))
    // Past MAX_ITEMS, keep the ones who have waited longest — the queue works oldest first — then list newest ring first.
    .sort((a, b) => a.rings[0]!.startedAt.getTime() - b.rings[0]!.startedAt.getTime())
    .slice(0, MAX_ITEMS)
    .sort((a, b) => b.last - a.last)
    .map(({ phone, rings, last }) => {
      const o = latestOrder.get(phone);
      const claim = liveClaim(rings, now);
      return {
        phone,
        lastRangAt: new Date(last).toISOString(),
        firstRangAt: rings[0]!.startedAt.toISOString(),
        rings: countRings(rings),
        claimedBy: claim ? { adminId: claim.adminId, name: claim.name } : null,
        claimedAt: claim ? claim.at.toISOString() : null,
        customerName: o?.customerName ?? null,
        orderId: o?.id ?? null,
        orderNumber: o?.orderNumber ?? null,
        items: o ? orderItemLines(o.items) : [],
        orderStatus: o?.status ?? null,
      };
    });
}

async function openRingsOf(rawPhone: string, now: Date): Promise<OpenRing[]> {
  const phone = dialableNumber(rawPhone);
  if (!phone) throw AppError.badRequest("Not a phone number");
  const rings = (await openRings(now, phone)).get(phone) ?? [];
  if (rings.length === 0) throw AppError.notFound("Nothing to call back on this number");
  return rings;
}

/** "I'm calling them back": holds the number for CALLBACK_CLAIM_MS so nobody else calls the same customer. */
export async function claimCallback(rawPhone: string, adminId: string, now: Date = new Date()): Promise<void> {
  const rings = await openRingsOf(rawPhone, now);
  const held = liveClaim(rings, now);
  if (held && held.adminId !== adminId) throw AppError.conflict(`${held.name} is already calling them back`);
  const stale = new Date(now.getTime() - CALLBACK_CLAIM_MS);
  // Guarded so two people pressing at once can't both take it.
  const taken = await prisma.phoneCall.updateMany({
    where: { id: { in: rings.map((r) => r.id) }, OR: [{ callbackClaimedById: null }, { callbackClaimedById: adminId }, { callbackClaimedAt: { lte: stale } }] },
    data: { callbackClaimedById: adminId, callbackClaimedAt: now },
  });
  if (taken.count === 0) throw AppError.conflict("Someone else is already calling them back");
}

/** Lets go of your own take, so someone else can call them. */
export async function releaseCallback(rawPhone: string, adminId: string, now: Date = new Date()): Promise<void> {
  const rings = await openRingsOf(rawPhone, now);
  await prisma.phoneCall.updateMany({
    where: { id: { in: rings.map((r) => r.id) }, callbackClaimedById: adminId },
    data: { callbackClaimedById: null, callbackClaimedAt: null },
  });
}

/** Takes the number off the call-back list without a call. A later ring puts it back. */
export async function dismissCallback(rawPhone: string, now: Date = new Date()): Promise<void> {
  const rings = await openRingsOf(rawPhone, now);
  await prisma.phoneCall.updateMany({
    where: { id: { in: rings.map((r) => r.id) } },
    data: { callbackClosedAt: now, callbackClaimedById: null, callbackClaimedAt: null },
  });
}

/** The person on the call writes (or clears) what was said. Only their own call. */
export async function setPhoneCallNote(id: string, adminId: string, note: string): Promise<void> {
  const row = await prisma.phoneCall.findUnique({ where: { id }, select: { adminId: true } });
  if (!row) throw AppError.notFound("Call not found");
  if (row.adminId !== adminId) throw AppError.forbidden("Only the person on the call can write its note");
  await prisma.phoneCall.update({ where: { id }, data: { note: note.trim() || null } });
}
