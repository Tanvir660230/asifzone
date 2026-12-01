import {
  dialableNumber,
  isBdMobileLocal,
  toBdInternationalDigits,
  type CallerLookup,
  type FinishPhoneCallInput,
  type PhoneCallEntry,
  type PhoneCallResult,
  type PhoneCallStats,
  type StartPhoneCallInput,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { getTimezone } from "../../domain/config/commerce-settings";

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

export async function startPhoneCall(adminId: string, input: StartPhoneCallInput): Promise<{ id: string }> {
  if (input.orderId) {
    const order = await prisma.order.findUnique({ where: { id: input.orderId }, select: { id: true } });
    if (!order) throw AppError.notFound("Order not found");
  }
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
  await prisma.phoneCall.update({
    where: { id },
    data: {
      result: input.result,
      sipCode: input.sipCode ?? null,
      endedAt: now,
      answeredAt,
      durationSec: answeredAt ? Math.max(0, Math.round((now.getTime() - answeredAt.getTime()) / 1000)) : null,
    },
  });
}

export async function listPhoneCalls(orderId: string): Promise<PhoneCallEntry[]> {
  const rows = await prisma.phoneCall.findMany({
    where: { orderId },
    orderBy: { startedAt: "desc" },
    take: 20,
    include: { admin: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    direction: r.direction as PhoneCallEntry["direction"],
    phone: r.phone,
    orderId: r.orderId,
    adminName: r.admin?.name ?? null,
    result: r.result as PhoneCallResult,
    startedAt: r.startedAt.toISOString(),
    durationSec: r.durationSec,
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
      select: { adminId: true, direction: true, result: true, durationSec: true, startedAt: true, admin: { select: { name: true } } },
    }),
    prisma.orderConfirmationAttempt.groupBy({ by: ["adminId"], where: { outcome: "CONFIRMED", createdAt: { gte: from, lt: to } }, _count: { _all: true } }),
    getTimezone(),
  ]);

  const staff = new Map<string, PhoneCallStats["byStaff"][number]>();
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, calls: 0, answered: 0 }));
  const totals = { calls: 0, answered: 0, talkSec: 0 };
  for (const c of calls) {
    const key = c.adminId ?? "";
    const s = staff.get(key) ?? { adminId: c.adminId, name: c.admin?.name ?? "Former staff", calls: 0, answered: 0, talkSec: 0, confirmed: 0 };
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
  };
}
