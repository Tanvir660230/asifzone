import {
  bestCallingHour,
  dialableNumber,
  isBdMobileLocal,
  orderItemLines,
  phoneSearchDigits,
  toBdInternationalDigits,
  type CallFindEntry,
  type CallerLookup,
  type FinishPhoneCallInput,
  type PhoneCallEntry,
  type PhoneCallLogEntry,
  type PhoneCallLogPage,
  type PhoneCallLogQuery,
  type PhoneCallResult,
  type PhoneCallStats,
  type PhoneCallsLive,
  type StartPhoneCallInput,
} from "@clothing-brand/shared";
import { PHONE_REGEX, businessDate, businessDayStartUtc } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { integrationSetting } from "../../config/integration-overrides";
import { AppError } from "../../lib/app-error";
import { captureError } from "../../lib/observability/error-capture";
import { getTimezone } from "../../domain/config/commerce-settings";
import { getProviders } from "../../providers/registry";
import { getSettings } from "../settings/settings.service";
import { unansweredMessageFor } from "../orders/unanswered-message";
import type { Prisma } from "@prisma/client";
import { SAME_RING_MS, numbersToCallBack } from "./call-followups.service";
import { countParcelsToCheck } from "./parcel-checks.service";
import { agentNames, callerByLabel } from "./call-agents";
import { CALL_ITEMS } from "./caller-card.service";
import { orderSearchOr, textMatches } from "../../lib/contact-search";

/**
 * The browser softphone's call log (components/admin/softphone). The admin's browser opens a row when a call starts and
 * closes it when the call ends; only that admin may close it. Feeds the order's call list, the incoming caller ID and the
 * call report. Logging never decides an order — confirmation outcomes go through the confirmation service.
 */

function localPhone(raw: string): string {
  const phone = dialableNumber(raw);
  if (!phone) throw AppError.badRequest("Not a phone number");
  return phone;
}

/** The ways a local number may have been stored on an order. */
function phoneVariants(local: string): string[] {
  if (!isBdMobileLocal(local)) return [local];
  const intl = toBdInternationalDigits(local);
  return [local, intl, `+${intl}`, local.slice(1)];
}

/** A call still RINGING after this long lost its end (a tab closed mid-call, a crash): it is closed as FAILED. */
const STALE_RINGING_MS = 2 * 60 * 60_000;

export async function startPhoneCall(adminId: string, input: StartPhoneCallInput): Promise<{ id: string }> {
  if (input.orderId) {
    const order = await prisma.order.findUnique({ where: { id: input.orderId }, select: { id: true } });
    if (!order) throw AppError.notFound("Order not found");
  }
  // This admin's calls that never got their end close now, so the report and the order lists don't show them ringing.
  await prisma.phoneCall.updateMany({
    where: { adminId, endedAt: null, startedAt: { lt: new Date(Date.now() - STALE_RINGING_MS) } },
    data: { result: "FAILED", endedAt: new Date() },
  });
  const row = await prisma.phoneCall.create({
    data: { direction: input.direction, phone: localPhone(input.phone), orderId: input.orderId ?? null, adminId },
    select: { id: true },
  });
  return row;
}

async function ownOpenCall(id: string, adminId: string) {
  const row = await prisma.phoneCall.findFirst({ where: { id, adminId } });
  if (!row) throw AppError.notFound("Call not found");
  return row;
}

/** The call was answered: starts the talk-time clock (once). */
export async function markPhoneCallAnswered(id: string, adminId: string): Promise<void> {
  const row = await ownOpenCall(id, adminId);
  if (row.answeredAt || row.endedAt) return;
  await prisma.phoneCall.update({ where: { id }, data: { answeredAt: new Date() } });
}

/** The call ended. The first result stands: a late duplicate (two hang-up signals) changes nothing. */
export async function finishPhoneCall(id: string, adminId: string, input: FinishPhoneCallInput): Promise<void> {
  const row = await ownOpenCall(id, adminId);
  if (row.endedAt) return;
  const now = new Date();
  const answeredAt = row.answeredAt ?? (input.answered || input.result === "ANSWERED" ? now : null);
  // An incoming call's order is known only after caller ID; it arrives with the end.
  const orderId = row.direction === "IN" && !row.orderId && input.orderId && (await prisma.order.findUnique({ where: { id: input.orderId }, select: { id: true } })) ? input.orderId : undefined;
  await prisma.phoneCall.update({
    where: { id },
    data: {
      ...(orderId ? { orderId } : {}),
      result: input.result,
      sipCode: input.sipCode ?? null,
      endedAt: now,
      answeredAt,
      durationSec: answeredAt ? Math.max(0, Math.round((now.getTime() - answeredAt.getTime()) / 1000)) : null,
    },
  });
  if (row.direction === "IN" && input.result === "MISSED") await noteMissedCall(row.phone, now);
  if (row.direction === "OUT" && row.orderId && (input.result === "NO_ANSWER" || input.result === "BUSY") && integrationSetting("IPCALL_UNANSWERED_SMS") === "on") {
    // Never holds up the call log: a failed SMS is reported and the next unanswered call that day tries again.
    void sendUnansweredSms(row.id, row.orderId, now).catch((err) => captureError(err, { msg: "[phone-calls] unanswered-call SMS failed:" }));
  }
}

/**
 * "We called to confirm your order" after an unanswered call — once per order per store day, on a pending order only,
 * with the self-confirm link when the store has that on (the same link as the order-placed SMS).
 */
async function sendUnansweredSms(callId: string, orderId: string, now: Date): Promise<void> {
  const timeZone = await getTimezone();
  const dayStart = businessDayStartUtc(businessDate(now, timeZone), timeZone);
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { orderNumber: true, customerName: true, customerPhone: true, status: true, paymentMethod: true, deletedAt: true } });
  const message = order && (await unansweredMessageFor(order));
  if (!order || !message) return;
  // Claim the order's SMS for the day under a lock on the order, so two unanswered calls finishing at once send one.
  const claimed = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`phone-call-sms:${orderId}`}))`;
    if (await tx.phoneCall.findFirst({ where: { orderId, smsSentAt: { gte: dayStart } }, select: { id: true } })) return false;
    await tx.phoneCall.update({ where: { id: callId }, data: { smsSentAt: now } });
    return true;
  });
  if (!claimed) return;
  try {
    await getProviders().sms.send({ to: order.customerPhone, body: message.sms });
  } catch (err) {
    await prisma.phoneCall.update({ where: { id: callId }, data: { smsSentAt: null } });
    throw err;
  }
}

/** A caller gets the "we'll call you back" SMS at most once in this long, however often they ring. */
const MISSED_SMS_EVERY_MS = 12 * 3_600_000;

/**
 * "Sorry we missed your call — we'll call you back": to a mobile number whose call nobody answered, at most once in 12
 * hours per number. Kept on the missed call's row (smsSentAt), claimed under a lock on the number.
 */
export async function sendMissedCallSms(phone: string, now: Date): Promise<boolean> {
  if (!PHONE_REGEX.test(phone)) return false;
  const callId = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`missed-call-sms:${phone}`}))`;
    const sent = await tx.phoneCall.findFirst({ where: { phone, direction: "IN", smsSentAt: { gte: new Date(now.getTime() - MISSED_SMS_EVERY_MS) } }, select: { id: true } });
    if (sent) return null;
    const missed = await tx.phoneCall.findFirst({ where: { phone, direction: "IN", result: "MISSED" }, orderBy: { startedAt: "desc" }, select: { id: true } });
    if (!missed) return null;
    await tx.phoneCall.update({ where: { id: missed.id }, data: { smsSentAt: now } });
    return missed.id;
  });
  if (!callId) return false;
  const store = await getSettings();
  const body = `${store.storeName}: দুঃখিত, আপনার কলটি এই মুহূর্তে ধরতে পারিনি। আমরা শীঘ্রই আপনাকে কল ব্যাক করছি।`;
  try {
    await getProviders().sms.send({ to: phone, body });
  } catch (err) {
    await prisma.phoneCall.update({ where: { id: callId }, data: { smsSentAt: null } });
    throw err;
  }
  return true;
}

/** Every admin browser on the line logs the same ring: one bell entry per caller per this window. */
const MISSED_CALL_DEDUPE_MS = 3 * 60_000;

/**
 * A customer rang and nobody answered: a bell entry for staff (Open order / New order), and a pending order of theirs
 * becomes due in Call now at once. Never changes anything else on the order.
 */
export async function noteMissedCall(phone: string, now: Date): Promise<void> {
  const since = new Date(now.getTime() - MISSED_CALL_DEDUPE_MS);
  // Every browser on the line reports the same ring at the same moment: one of them notes it, under a lock on the number.
  const first = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`missed-call:${phone}`}))`;
    // Someone answered it after all (a PBX that doesn't say "answered elsewhere"), or it is already on the bell.
    const answered = await tx.phoneCall.findFirst({ where: { phone, direction: "IN", result: { in: ["ANSWERED", "ELSEWHERE"] }, startedAt: { gt: since } }, select: { id: true } });
    const noted = await tx.notification.findFirst({ where: { type: "order.missed_call", createdAt: { gt: since }, body: { contains: phone } }, select: { id: true } });
    if (answered || noted) return false;
    await tx.notification.create({ data: { type: "order.missed_call", title: "Missed call", body: phone } });
    return true;
  });
  if (!first) return;
  if (integrationSetting("IPCALL_MISSED_SMS") === "on") {
    // Never holds up the bell: a failed SMS is reported, and the caller's next missed call tries again.
    void sendMissedCallSms(phone, now).catch((err) => captureError(err, { msg: "[phone-calls] missed-call SMS failed:" }));
  }
  const caller = await lookupCaller(phone);
  const pending = caller.lastOrder?.status === "PENDING" ? caller.lastOrder : null;
  if (pending) {
    await prisma.order.updateMany({
      where: { id: pending.id, status: "PENDING", confirmationEscalatedAt: null, OR: [{ followUpAt: null }, { followUpAt: { gt: now } }] },
      data: { followUpAt: now },
    });
  }
  const who = caller.customerName ?? "an unknown number";
  // The placeholder taken under the lock gets its words and link.
  await prisma.notification.updateMany({
    where: { type: "order.missed_call", title: "Missed call", body: phone, createdAt: { gt: since } },
    data: {
      title: `Missed call from ${who}`,
      body: caller.lastOrder ? `${phone} · last order ${caller.lastOrder.orderNumber}${pending ? " — moved to Call now" : ""}` : `${phone} · no orders yet`,
      link: caller.lastOrder ? `/admin/orders/${caller.lastOrder.id}` : `/admin/orders/new?phone=${encodeURIComponent(phone)}`,
    },
  });
}

/**
 * A ring the server heard on the store line (line-watcher.ts) once it is over. A browser that rang logs the ring itself
 * (and notes it as missed), so the server logs it only when no browser did: nobody had the admin open, or everyone had
 * calls off. Returns who heard it.
 */
export async function recordServerRing(input: { from: string; startedAt: Date; endedAt: Date; answeredElsewhere: boolean }): Promise<{ phone: string | null; heardInBrowser: boolean; answered: boolean }> {
  const phone = dialableNumber(input.from);
  if (!phone) return { phone: null, heardInBrowser: false, answered: input.answeredElsewhere };
  const browserRows = await prisma.phoneCall.findMany({
    where: { phone, direction: "IN", adminId: { not: null }, startedAt: { gte: new Date(input.startedAt.getTime() - 15_000), lte: input.endedAt } },
    select: { result: true, answeredAt: true },
  });
  const answered = input.answeredElsewhere || browserRows.some((r) => r.result === "ANSWERED" || r.answeredAt !== null);
  if (browserRows.length > 0) return { phone, heardInBrowser: true, answered };
  const caller = await lookupCaller(phone).catch(() => null);
  // Once per ring, even when two API processes heard it (a deploy overlaps them for a moment).
  const created = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`server-ring:${phone}`}))`;
    const window = { gte: new Date(input.startedAt.getTime() - 10_000), lte: new Date(input.startedAt.getTime() + 10_000) };
    if (await tx.phoneCall.findFirst({ where: { phone, direction: "IN", adminId: null, startedAt: window }, select: { id: true } })) return false;
    await tx.phoneCall.create({
      data: {
        direction: "IN",
        phone,
        orderId: caller?.lastOrder?.id ?? null,
        adminId: null,
        // Picked up on a phone outside the admin (a SIP app on the same line): not missed, and not anyone's call here.
        result: input.answeredElsewhere ? "ELSEWHERE" : "MISSED",
        startedAt: input.startedAt,
        endedAt: input.endedAt,
      },
    });
    return true;
  });
  if (created && !input.answeredElsewhere) await noteMissedCall(phone, input.endedAt);
  return { phone, heardInBrowser: false, answered };
}

/** A row the report counts as a call by this person: every outgoing call, and an incoming ring only when this browser
 * dealt with it (answered or declined) — every browser on a shared line logs each ring. */
const countsAsCall = (c: { direction: string; result: string }) => c.direction === "OUT" || c.result === "ANSWERED" || c.result === "DECLINED";

export async function listPhoneCalls(orderId: string): Promise<PhoneCallEntry[]> {
  const rows = await prisma.phoneCall.findMany({
    where: { orderId },
    orderBy: { startedAt: "desc" },
    take: 20,
    include: { admin: { select: { name: true } }, _count: { select: { pbxRecords: { where: { recordingUrl: { not: null }, durationSec: { gt: 0 }, status: "ANSWERED" } } } } },
  });
  const names = agentNames();
  return rows.map((r) => ({
    id: r.id,
    direction: r.direction as PhoneCallEntry["direction"],
    phone: r.phone,
    orderId: r.orderId,
    adminName: callerByLabel(r.admin?.name, r.agentExtension, names),
    result: r.result as PhoneCallResult,
    startedAt: r.startedAt.toISOString(),
    durationSec: r.durationSec,
    note: r.note,
    recording: r._count.pbxRecords > 0,
  }));
}

/**
 * The Calls page: every call, newest first, a page at a time. A ring that another browser on the line answered
 * (ELSEWHERE) is not shown — the answered row is — and one unanswered ring logged by several browsers shows once, as
 * nobody's call. `admin` narrows to the calls that person made or took.
 */
export async function phoneCallLog(query: PhoneCallLogQuery, meId: string): Promise<PhoneCallLogPage> {
  const and: Prisma.PhoneCallWhereInput[] = [{ result: { not: "ELSEWHERE" } }];
  if (query.direction) and.push({ direction: query.direction });
  if (query.result) and.push({ result: query.result });
  if (query.admin) {
    and.push({ adminId: query.admin === "me" ? meId : query.admin });
    and.push({ OR: [{ direction: "OUT" }, { result: { in: ["ANSWERED", "DECLINED"] } }] });
  }
  if (query.from) and.push({ startedAt: { gte: query.from } });
  if (query.to) and.push({ startedAt: { lt: query.to } });
  const q = query.q?.trim();
  if (q) {
    const or: Prisma.PhoneCallWhereInput[] = [];
    or.push(...phoneSearchDigits(q).filter((d) => d.length >= 3).map((d) => ({ phone: { contains: d } })));
    if (q.length >= 2) {
      const orders = await prisma.order.findMany({
        where: { deletedAt: null, OR: textMatches(q).flatMap((text) => [{ customerName: text }, { orderNumber: text }]) },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { id: true, customerPhone: true, altPhone: true },
      });
      const phones = new Set<string>();
      for (const o of orders) for (const p of [o.customerPhone, o.altPhone]) if (p) phones.add(dialableNumber(p) ?? p);
      if (orders.length > 0) or.push({ orderId: { in: orders.map((o) => o.id) } }, { phone: { in: [...phones] } });
    }
    if (or.length === 0) return { items: [], nextCursor: null };
    and.push({ OR: or });
  }

  const rows = await prisma.phoneCall.findMany({
    where: { AND: and },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    include: { admin: { select: { name: true } }, order: { select: { orderNumber: true, customerName: true, items: CALL_ITEMS } }, _count: { select: { pbxRecords: { where: { recordingUrl: { not: null }, durationSec: { gt: 0 }, status: "ANSWERED" } } } } },
  });
  const more = rows.length > query.limit;
  const names = agentNames();
  const page = rows.slice(0, query.limit);

  // One ring, several browsers: keep the first row of each unanswered ring.
  const shown: typeof page = [];
  for (const r of page) {
    const dup = r.direction === "IN" && r.result === "MISSED" && shown.some((s) => s.phone === r.phone && s.direction === "IN" && s.result === "MISSED" && Math.abs(s.startedAt.getTime() - r.startedAt.getTime()) <= SAME_RING_MS);
    if (!dup) shown.push(r);
  }

  // Calls without an order of their own still name the number's customer (their latest order).
  const unnamed = [...new Set(shown.filter((r) => !r.order).map((r) => r.phone))];
  const latestOf = new Map<string, { customerName: string; items: string[] }>();
  if (unnamed.length > 0) {
    const variants = unnamed.flatMap(phoneVariants);
    const orders = await prisma.order.findMany({
      where: { deletedAt: null, OR: [{ customerPhone: { in: variants } }, { altPhone: { in: variants } }] },
      orderBy: { createdAt: "desc" },
      take: unnamed.length * 5,
      select: { customerName: true, customerPhone: true, altPhone: true, items: CALL_ITEMS },
    });
    for (const o of orders) {
      for (const p of [o.customerPhone, o.altPhone]) {
        const local = p ? dialableNumber(p) : null;
        if (local && !latestOf.has(local)) latestOf.set(local, { customerName: o.customerName, items: orderItemLines(o.items) });
      }
    }
  }

  return {
    items: shown.map((r) => {
      const missed = r.direction === "IN" && r.result === "MISSED";
      return {
        id: r.id,
        direction: r.direction as PhoneCallLogEntry["direction"],
        phone: r.phone,
        orderId: r.orderId,
        orderNumber: r.order?.orderNumber ?? null,
        customerName: r.order?.customerName ?? latestOf.get(r.phone)?.customerName ?? null,
        items: r.order ? orderItemLines(r.order.items) : (latestOf.get(r.phone)?.items ?? []),
        adminId: missed ? null : r.adminId,
        adminName: missed ? null : callerByLabel(r.admin?.name, r.agentExtension, names),
        result: r.result as PhoneCallResult,
        startedAt: r.startedAt.toISOString(),
        durationSec: r.durationSec,
        note: r.note,
        recording: r._count.pbxRecords > 0,
      };
    }),
    nextCursor: more ? page[page.length - 1]!.id : null,
  };
}

/** How many orders a name may match before the list of people is cut from them, and how many people it shows. */
const FIND_ORDERS = 60;
const FIND_PEOPLE = 8;

/** Someone to call, by name, number or order number: one row per phone, on their newest matching order, with what they
 * ordered and how the last call went. */
export async function findToCall(q: string): Promise<CallFindEntry[]> {
  const orders = await prisma.order.findMany({
    where: { deletedAt: null, OR: orderSearchOr(q) },
    orderBy: { createdAt: "desc" },
    take: FIND_ORDERS,
    select: { id: true, orderNumber: true, status: true, customerName: true, customerPhone: true, altPhone: true, items: CALL_ITEMS },
  });
  const digits = phoneSearchDigits(q);
  const people = new Map<string, (typeof orders)[number]>();
  for (const o of orders) {
    // Searched by their other number: that is the one to ring.
    const byAlt = o.altPhone && digits.some((d) => o.altPhone!.includes(d)) && !digits.some((d) => o.customerPhone.includes(d));
    const phone = dialableNumber(byAlt ? o.altPhone! : o.customerPhone);
    if (phone && !people.has(phone)) people.set(phone, o);
  }
  const shown = [...people].slice(0, FIND_PEOPLE);
  const calls = await prisma.phoneCall.findMany({
    where: { phone: { in: shown.map(([phone]) => phone) }, result: { not: "ELSEWHERE" } },
    orderBy: { startedAt: "desc" },
    distinct: ["phone"],
    select: { phone: true, startedAt: true, direction: true, result: true },
  });
  const lastCall = new Map(calls.map((c) => [c.phone, { startedAt: c.startedAt.toISOString(), direction: c.direction as "OUT" | "IN", result: c.result as PhoneCallResult }]));
  return shown.map(([phone, o]) => ({
    phone,
    customerName: o.customerName,
    orderId: o.id,
    orderNumber: o.orderNumber,
    orderStatus: o.status,
    items: orderItemLines(o.items),
    lastCall: lastCall.get(phone) ?? null,
  }));
}

/** Incoming caller ID: the customer behind a number and their latest order. */
export async function lookupCaller(raw: string): Promise<CallerLookup> {
  const phone = localPhone(raw);
  const where = { customerPhone: { in: phoneVariants(phone) }, deletedAt: null };
  const [orderCount, last] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findFirst({
      where,
      orderBy: { createdAt: "desc" },
      select: { id: true, orderNumber: true, status: true, total: true, createdAt: true, customerName: true },
    }),
  ]);
  return {
    phone,
    customerName: last?.customerName ?? null,
    orderCount,
    lastOrder: last ? { id: last.id, orderNumber: last.orderNumber, status: last.status, total: Number(last.total), createdAt: last.createdAt.toISOString() } : null,
  };
}

/** Hour of day (0–23) of `date` in the store's time zone. */
function localHour(date: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hour12: false }).format(date)) % 24;
}

/** The call report: calls, answers and talk time per staff (with confirmations they recorded) and answer rate by hour. */
export async function phoneCallStats(from: Date, to: Date): Promise<PhoneCallStats> {
  const [calls, confirmed, timeZone] = await Promise.all([
    prisma.phoneCall.findMany({
      where: { startedAt: { gte: from, lt: to } },
      select: { adminId: true, agentExtension: true, direction: true, result: true, durationSec: true, startedAt: true, admin: { select: { name: true } } },
    }),
    prisma.orderConfirmationAttempt.groupBy({ by: ["adminId"], where: { outcome: "CONFIRMED", createdAt: { gte: from, lt: to } }, _count: { _all: true } }),
    getTimezone(),
  ]);

  const staff = new Map<string, PhoneCallStats["byStaff"][number]>();
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, calls: 0, answered: 0 }));
  const incomingByHour = Array.from({ length: 24 }, (_, hour) => ({ hour, calls: 0, missed: 0 }));
  const incoming = { calls: 0, missed: 0 };
  const totals = { calls: 0, answered: 0, talkSec: 0 };
  const names = agentNames();
  for (const c of calls) {
    // Every ring that reached the store, answered or not (a call still ringing, or answered on another phone, isn't one).
    if (c.direction === "IN" && c.result !== "RINGING" && c.result !== "ELSEWHERE") {
      const h = incomingByHour[localHour(c.startedAt, timeZone)]!;
      const missed = c.result === "MISSED";
      h.calls += 1;
      h.missed += missed ? 1 : 0;
      incoming.calls += 1;
      incoming.missed += missed ? 1 : 0;
    }
    if (!countsAsCall(c)) continue;
    // Calls made in the IP Call app have no admin, only the extension: named like the call log names them.
    const key = c.adminId ?? (c.agentExtension ? `ext:${c.agentExtension}` : "");
    const s = staff.get(key) ?? {
      adminId: c.adminId,
      name: c.admin?.name ?? (c.agentExtension ? callerByLabel(null, c.agentExtension, names) ?? "Store line" : "Former staff"),
      calls: 0,
      answered: 0,
      talkSec: 0,
      confirmed: 0,
    };
    const answered = c.result === "ANSWERED";
    s.calls += 1;
    s.answered += answered ? 1 : 0;
    s.talkSec += c.durationSec ?? 0;
    staff.set(key, s);
    totals.calls += 1;
    totals.answered += answered ? 1 : 0;
    totals.talkSec += c.durationSec ?? 0;
    if (c.direction === "OUT") {
      const h = byHour[localHour(c.startedAt, timeZone)]!;
      h.calls += 1;
      h.answered += answered ? 1 : 0;
    }
  }
  for (const row of confirmed) {
    const s = staff.get(row.adminId ?? "");
    if (s) s.confirmed = row._count._all;
  }
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    totals,
    byStaff: [...staff.values()].sort((a, b) => b.calls - a.calls),
    byHour,
    incomingByHour,
    incoming,
  };
}

const LEARNED_HOUR_TTL_MS = 60 * 60_000;
let learnedHour: { value: number | null; at: number } | null = null;

/** The calling hour customers have answered most over the last 30 days (null until the log is thick enough). Used for
 * next-morning confirmation retries; recomputed at most hourly. */
export async function learnedCallingHour(): Promise<number | null> {
  if (learnedHour && Date.now() - learnedHour.at < LEARNED_HOUR_TTL_MS) return learnedHour.value;
  const to = new Date();
  const stats = await phoneCallStats(new Date(to.getTime() - 30 * 86_400_000), to);
  learnedHour = { value: bestCallingHour(stats.byHour), at: Date.now() };
  return learnedHour.value;
}

/** A call still open after this long lost its end signal (tab closed mid-call); it is not "on a call" any more. */
const STALE_OPEN_CALL_MS = 60 * 60_000;

/** Call now's live strip: open calls (who and with whom) and today's totals per person, store day. */
export async function phoneCallsLive(now: Date = new Date()): Promise<PhoneCallsLive> {
  const timeZone = await getTimezone();
  const dayStart = businessDayStartUtc(businessDate(now, timeZone), timeZone);
  const [open, today, missed, parcels] = await Promise.all([
    prisma.phoneCall.findMany({
      // On a call: dialling out, or an incoming call that was picked up (a ringing line isn't anyone's call yet).
      where: { endedAt: null, startedAt: { gt: new Date(now.getTime() - STALE_OPEN_CALL_MS) }, OR: [{ direction: "OUT" }, { answeredAt: { not: null } }] },
      orderBy: { startedAt: "asc" },
      select: { adminId: true, phone: true, startedAt: true, answeredAt: true, admin: { select: { name: true } }, order: { select: { customerName: true } } },
    }),
    prisma.phoneCall.findMany({
      where: { startedAt: { gte: dayStart } },
      select: { adminId: true, direction: true, result: true, durationSec: true, admin: { select: { name: true } } },
    }),
    numbersToCallBack(now),
    countParcelsToCheck(now),
  ]);
  const staff = new Map<string, PhoneCallsLive["byStaff"][number]>();
  const totals = { calls: 0, answered: 0, talkSec: 0 };
  for (const c of today) {
    if (!countsAsCall(c)) continue;
    const key = c.adminId ?? "";
    const s = staff.get(key) ?? { adminId: c.adminId, name: c.admin?.name ?? "Former staff", calls: 0, answered: 0 };
    s.calls += 1;
    if (c.result === "ANSWERED") s.answered += 1;
    staff.set(key, s);
    totals.calls += 1;
    if (c.result === "ANSWERED") totals.answered += 1;
    totals.talkSec += c.durationSec ?? 0;
  }
  return {
    onCall: open.map((c) => ({ adminId: c.adminId, name: c.admin?.name ?? "Someone", phone: c.phone, customerName: c.order?.customerName ?? null, since: (c.answeredAt ?? c.startedAt).toISOString() })),
    today: totals,
    byStaff: [...staff.values()].sort((a, b) => b.calls - a.calls),
    missedOpen: missed,
    parcelsToCheck: parcels,
  };
}
