import { PHONE_REGEX, businessDate, businessDayStartUtc, dialableNumber } from "@clothing-brand/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { integrationSetting } from "../../config/integration-overrides";
import { AppError } from "../../lib/app-error";
import { constantTimeEqual, signPayload } from "../../lib/token-hash";
import { getTimezone } from "../../domain/config/commerce-settings";
import { applyOrderTransition, runTransitionSideEffects, type OrderTransitionOutcome } from "../orders/order.service";
import { lockOrder } from "../orders/confirmation.service";

/**
 * Automatic confirmation calls (2026-12-20). A new cash-on-delivery order from the website is rung by IP Call BD's Voice
 * Call API, which plays the store's recorded message: press 1 to confirm, press 2 to talk to staff. The result comes back
 * on a signed webhook. Pressing 1 confirms exactly as the SMS self-confirm link does (an OrderConfirmationAttempt with no
 * admin, the same transition and side effects); pressing 2 puts the order in Call now with a bell entry. Anything else
 * leaves the order to staff as it was. One call per order, only in calling hours, at most a set number a day, and never
 * for an order staff entered or already worked on.
 */

const VOICE_API_URL = "https://portal.ipcall.bd/voiceapi/newrequest/";
const DEFAULT_DAILY_LIMIT = 20;
const DEFAULT_DELAY_MIN = 10;
/** Calling hours, store time: 9:00 to 21:30. An order placed at night is called the next morning. */
const CALL_FROM_MIN = 9 * 60;
const CALL_UNTIL_MIN = 21 * 60 + 30;
/** Orders older than this when first eligible are left to staff (a call a day later would only confuse). */
const MAX_AGE_MS = 20 * 3_600_000;
/** A Bangladesh mobile number, the only kind the Voice Call API rings. */
const MOBILE = PHONE_REGEX;
/** The second call goes this long after the first, when nothing came of it. */
const RETRY_AFTER_MS = 2 * 3_600_000;

export type VoiceCaller = (input: { number: string; campaign: string; webhook: string; data: string }) => Promise<void>;

/** IP Call BD's Voice Call API. Throws with its own words when the request is refused. */
export function ipcallVoiceCaller(apiKey: string): VoiceCaller {
  return async ({ number, campaign, webhook, data }) => {
    const url = new URL(VOICE_API_URL);
    url.searchParams.set("api_key", apiKey);
    url.searchParams.set("number", number);
    url.searchParams.set("campaign_name", campaign);
    url.searchParams.set("webhook", webhook);
    url.searchParams.set("data", data);
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => null)) as { status?: string; message?: string } | null;
    if (!res.ok || body?.status !== "success") throw new Error(`IP Call BD refused the call: ${body?.message ?? `HTTP ${res.status}`}`);
  };
}

const secret = () => process.env.ORDER_LINK_SECRET || env.jwtAccessSecret;
const sign = (id: string) => Buffer.from(signPayload(`auto-call:${id}`, secret()), "hex").toString("base64url").slice(0, 22);

/** The webhook path token for one call: `<call id>.<signature>`, so a guessed or reused URL can't touch another order. */
export function autoCallHookToken(id: string): string {
  return `${id}.${sign(id)}`;
}

export function parseAutoCallHookToken(token: string): string | null {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = token.slice(0, dot);
  return constantTimeEqual(token.slice(dot + 1), sign(id)) ? id : null;
}

export const autoCallHookUrl = (id: string) => `${env.apiOrigin.replace(/\/+$/, "")}/api/ipcall/voice-hook/${autoCallHookToken(id)}`;

/** Minutes past midnight in the store's time zone. */
function minutesOfDay(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return n("hour") * 60 + n("minute");
}

const positiveInt = (raw: string, fallback: number) => {
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** On, with a voice file named: the settings an automatic call needs (the API key is checked by the caller). */
export function autoConfirmSettings() {
  return {
    on: integrationSetting("IPCALL_CONFIRM_CALL") === "on",
    voice: integrationSetting("IPCALL_CONFIRM_VOICE").trim(),
    dailyLimit: positiveInt(integrationSetting("IPCALL_CONFIRM_DAILY_LIMIT"), DEFAULT_DAILY_LIMIT),
    delayMin: positiveInt(integrationSetting("IPCALL_CONFIRM_DELAY"), DEFAULT_DELAY_MIN),
    retry: integrationSetting("IPCALL_CONFIRM_RETRY") === "on",
  };
}

/** Calls that count towards the day's limit: every one IP Call BD accepted. */
const PLACED = ["REQUESTED", "ANSWERED", "UNANSWERED"];

/**
 * Rings the orders that are due, within the day's limit. Returns how many calls were placed and how many failed.
 * The call row is written before IP Call BD is asked, under the order's unique key, so two servers never call twice.
 */
export async function placeAutoConfirmCalls(call: VoiceCaller, now = new Date()): Promise<{ placed: number; failed: number }> {
  const settings = autoConfirmSettings();
  if (!settings.on || !settings.voice) return { placed: 0, failed: 0 };
  const timeZone = await getTimezone();
  const minute = minutesOfDay(now, timeZone);
  if (minute < CALL_FROM_MIN || minute >= CALL_UNTIL_MIN) return { placed: 0, failed: 0 };
  const dayStart = businessDayStartUtc(businessDate(now, timeZone), timeZone);
  const [first, second] = await Promise.all([
    prisma.autoConfirmCall.count({ where: { requestedAt: { gte: dayStart }, status: { in: PLACED } } }),
    prisma.autoConfirmCall.count({ where: { retriedAt: { gte: dayStart } } }),
  ]);
  const room = settings.dailyLimit - first - second;
  if (room <= 0) return { placed: 0, failed: 0 };

  const due = await prisma.order.findMany({
    where: {
      status: "PENDING",
      paymentMethod: "COD",
      deletedAt: null,
      createdAt: { lte: new Date(now.getTime() - settings.delayMin * 60_000), gte: new Date(now.getTime() - MAX_AGE_MS) },
      autoConfirmCall: { is: null },
      // Staff entered it, or already worked on it (a call, a note, a hold): they are on it.
      confirmationAttempts: { none: {} },
      statusHistory: { none: { changedByAdminId: { not: null } } },
    },
    select: { id: true, orderNumber: true, customerPhone: true },
    orderBy: { createdAt: "asc" },
    take: room,
  });

  let placed = 0;
  let failed = 0;
  for (const order of due) {
    const phone = dialableNumber(order.customerPhone) ?? "";
    let row: { id: string };
    try {
      row = await prisma.autoConfirmCall.create({
        data: { orderId: order.id, phone: phone || order.customerPhone.slice(0, 32), status: MOBILE.test(phone) ? "REQUESTED" : "FAILED", requestedAt: now, ...(MOBILE.test(phone) ? {} : { error: "Not a mobile number" }) },
        select: { id: true },
      });
    } catch (err) {
      // Another server took this order first.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
    if (!MOBILE.test(phone)) {
      failed++;
      continue;
    }
    try {
      await call({ number: phone, campaign: settings.voice, webhook: autoCallHookUrl(row.id), data: order.orderNumber });
      placed++;
    } catch (err) {
      failed++;
      await prisma.autoConfirmCall.update({ where: { id: row.id }, data: { status: "FAILED", error: (err instanceof Error ? err.message : String(err)).slice(0, 500) } });
    }
  }

  // A second call, once, to customers the first one got nothing from, new orders first, within what is left of the day.
  if (settings.retry && room - due.length > 0) {
    const again = await prisma.autoConfirmCall.findMany({
      where: {
        retriedAt: null,
        status: { in: PLACED },
        OR: [{ outcome: null }, { outcome: "NONE" }],
        requestedAt: { lte: new Date(now.getTime() - RETRY_AFTER_MS), gte: new Date(now.getTime() - MAX_AGE_MS) },
        order: {
          status: "PENDING",
          paymentMethod: "COD",
          deletedAt: null,
          confirmationAttempts: { none: {} },
          statusHistory: { none: { changedByAdminId: { not: null } } },
        },
      },
      select: { id: true, phone: true, order: { select: { orderNumber: true } } },
      orderBy: { requestedAt: "asc" },
      take: room - due.length,
    });
    for (const row of again) {
      // Claimed first, so two servers never ring twice.
      const claimed = await prisma.autoConfirmCall.updateMany({ where: { id: row.id, retriedAt: null }, data: { retriedAt: now, status: "REQUESTED" } });
      if (claimed.count === 0) continue;
      try {
        await call({ number: row.phone, campaign: settings.voice, webhook: autoCallHookUrl(row.id), data: row.order.orderNumber });
        placed++;
      } catch (err) {
        failed++;
        await prisma.autoConfirmCall.update({ where: { id: row.id }, data: { error: (err instanceof Error ? err.message : String(err)).slice(0, 500) } });
      }
    }
  }
  return { placed, failed };
}

export interface VoiceHookPayload {
  id?: unknown;
  status_code?: unknown;
  status?: unknown;
  DTMF?: unknown;
  dtmf?: unknown;
  data?: unknown;
}

const text = (v: unknown, max: number) => (v === undefined || v === null ? "" : String(v).trim().slice(0, max));

/** "Answered" as IP Call BD words it, and not "No Answer". */
const isAnswered = (status: string) => /answer/i.test(status) && !/no\s*answer|not\s*answer|unanswer/i.test(status);

/**
 * IP Call BD's report on one call. It may report more than once (ringing, answered, the key pressed); the order is
 * changed once, on the first report that carries a key. A call that already confirmed or asked for staff is never
 * changed again.
 */
export async function handleVoiceHook(token: string, payload: VoiceHookPayload, now = new Date()): Promise<{ outcome: string | null }> {
  const id = parseAutoCallHookToken(token);
  if (!id) throw AppError.notFound("Unknown call");
  const row = await prisma.autoConfirmCall.findUnique({ where: { id }, select: { id: true, orderId: true, outcome: true } });
  if (!row) throw AppError.notFound("Unknown call");

  const dtmf = text(payload.DTMF ?? payload.dtmf, 8);
  const providerStatus = text(payload.status, 40);
  const providerId = text(payload.id, 40);
  const answered = isAnswered(providerStatus) || dtmf !== "";
  const callFacts = { dtmf: dtmf || null, providerStatus: providerStatus || null, providerId: providerId || null, resultAt: now, status: answered ? "ANSWERED" : providerStatus ? "UNANSWERED" : "REQUESTED" };

  if (row.outcome === "CONFIRMED" || row.outcome === "WANTS_CALL" || row.outcome === "SKIPPED") return { outcome: row.outcome };

  const key = dtmf.charAt(0);
  if (key !== "1" && key !== "2") {
    await prisma.autoConfirmCall.update({ where: { id }, data: { ...callFacts, outcome: answered ? "NONE" : null } });
    return { outcome: answered ? "NONE" : null };
  }

  const confirm = key === "1";
  let transition: OrderTransitionOutcome | null = null;
  const outcome = await prisma.$transaction(async (tx) => {
    // Once per call, whichever report gets here first.
    const claimed = await tx.autoConfirmCall.updateMany({ where: { id, OR: [{ outcome: null }, { outcome: "NONE" }] }, data: { ...callFacts, outcome: "SKIPPED" } });
    if (claimed.count === 0) return null;
    const order = await lockOrder(tx, row.orderId);
    const payment = await tx.order.findUniqueOrThrow({ where: { id: row.orderId }, select: { paymentMethod: true, orderNumber: true, customerName: true } });
    if (order.status !== "PENDING" || order.deletedAt || payment.paymentMethod !== "COD") return "SKIPPED";
    if (confirm) {
      await tx.orderConfirmationAttempt.create({ data: { orderId: row.orderId, adminId: null, outcome: "CONFIRMED", note: "Pressed 1 on the automatic call" } });
      transition = await applyOrderTransition(tx, row.orderId, { status: "CONFIRMED", note: "Confirmed by the customer on the automatic call" }, { adminId: null });
      await tx.order.update({
        where: { id: row.orderId },
        data: { followUpAt: null, confirmationClaimedById: null, confirmationClaimedAt: null, confirmationEscalatedAt: null, confirmationEscalationReason: null },
      });
    } else {
      await tx.orderConfirmationAttempt.create({ data: { orderId: row.orderId, adminId: null, outcome: "CALLBACK_REQUESTED", note: "Pressed 2 on the automatic call — wants to talk" } });
      await tx.order.update({ where: { id: row.orderId }, data: { followUpAt: now } });
      await tx.notification.create({
        data: {
          type: "order.call_requested",
          title: `${payment.customerName.trim() || "A customer"} wants a call`,
          body: `${payment.orderNumber} · pressed 2 on the automatic call — moved to Call now`,
          link: `/admin/orders/${row.orderId}`,
        },
      });
    }
    const result = confirm ? "CONFIRMED" : "WANTS_CALL";
    await tx.autoConfirmCall.update({ where: { id }, data: { outcome: result } });
    return result;
  });
  if (transition) await runTransitionSideEffects(transition);
  return { outcome: outcome ?? (await prisma.autoConfirmCall.findUnique({ where: { id }, select: { outcome: true } }))?.outcome ?? null };
}

export interface AutoCallSummary {
  on: boolean;
  ready: boolean;
  /** noReply: picked up without pressing, or IP Call BD sent no result within 30 minutes (it reports only key presses). */
  today: { called: number; confirmed: number; wantsCall: number; noAnswer: number; noReply: number; failed: number };
  dailyLimit: number;
}

const NO_REPLY_AFTER_MS = 30 * 60_000;

/** Today's automatic calls, for the Calls page. */
export async function autoCallSummary(now = new Date()): Promise<AutoCallSummary> {
  const settings = autoConfirmSettings();
  const timeZone = await getTimezone();
  const dayStart = businessDayStartUtc(businessDate(now, timeZone), timeZone);
  const rows = await prisma.autoConfirmCall.groupBy({ by: ["status", "outcome"], where: { requestedAt: { gte: dayStart } }, _count: { _all: true } });
  const sum = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((n, r) => n + r._count._all, 0);
  // A late report still counts: nothing is written here, the row stays open for the webhook.
  const noReply = await prisma.autoConfirmCall.count({
    where: {
      requestedAt: { gte: dayStart },
      OR: [
        { status: "ANSWERED", OR: [{ outcome: null }, { outcome: "NONE" }] },
        { status: "REQUESTED", outcome: null, requestedAt: { lt: new Date(now.getTime() - NO_REPLY_AFTER_MS) }, OR: [{ retriedAt: null }, { retriedAt: { lt: new Date(now.getTime() - NO_REPLY_AFTER_MS) } }] },
      ],
    },
  });
  return {
    on: settings.on,
    ready: settings.on && Boolean(settings.voice) && Boolean(integrationSetting("IPCALL_API_KEY").trim()),
    dailyLimit: settings.dailyLimit,
    today: {
      called: sum((r) => PLACED.includes(r.status)),
      confirmed: sum((r) => r.outcome === "CONFIRMED"),
      wantsCall: sum((r) => r.outcome === "WANTS_CALL"),
      noAnswer: sum((r) => r.status === "UNANSWERED"),
      noReply,
      failed: sum((r) => r.status === "FAILED"),
    },
  };
}
