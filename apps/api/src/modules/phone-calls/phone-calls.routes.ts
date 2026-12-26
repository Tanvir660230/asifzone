import { Router } from "express";
import { callPushSubscriptionSchema, callPushUnsubscribeSchema, callbackReportQuerySchema, finishPhoneCallSchema, phoneCallAvailabilitySchema, phoneCallHeartbeatSchema, phoneCallFindQuerySchema, phoneCallLogQuerySchema, phoneCallNoteSchema, phoneCallRingReleaseSchema, parcelCheckSchema, startPhoneCallSchema, type PhoneCallLogQuery } from "@clothing-brand/shared";
import { asyncHandler } from "../../lib/async-handler";
import { AppError } from "../../lib/app-error";
import { validate } from "../../middlewares/validate";
import { can } from "../../domain/auth/authorization";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { findToCall, finishPhoneCall, listPhoneCalls, markPhoneCallAnswered, phoneCallLog, phoneCallStats, phoneCallsLive, startPhoneCall } from "./phone-calls.service";
import { callerCard } from "./caller-card.service";
import { callbackReport } from "./callback-report";
import { callPushKey, presenceView, recordHeartbeat, sendTestCallPush, setAvailability, subscribeCallPush, unsubscribeCallPush } from "./call-presence.service";
import { customerTimeline } from "./customer-timeline.service";
import { claimCallback, dismissCallback, missedCallsToReturn, releaseCallback, setPhoneCallNote } from "./call-followups.service";
import { parcelsToCheck, recordParcelCheck } from "./parcel-checks.service";
import { releaseRing } from "./line-watch.runner";
import { recordingFor } from "./pbx-sync.service";
import { autoCallSummary } from "./auto-confirm-call.service";
import { lineBalance } from "./line-balance";

/** The browser softphone's call log (phone-calls.service.ts). Staff who call customers (orders.read) write and read it; the
 * report across staff is the owner's (audit.read, like Team activity). */
export const phoneCallsRouter = Router();

const adminIdOf = (req: { admin?: { adminId: string } }) => {
  if (!req.admin) throw AppError.unauthorized();
  return req.admin.adminId;
};

phoneCallsRouter.post(
  "/", requireAdmin, requirePermission("orders.read"), validate(startPhoneCallSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await startPhoneCall(adminIdOf(req), req.body));
  }),
);

phoneCallsRouter.get(
  "/", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    const orderId = typeof req.query.orderId === "string" ? req.query.orderId : "";
    if (!orderId) throw AppError.badRequest("orderId is required");
    res.json({ items: await listPhoneCalls(orderId) });
  }),
);

phoneCallsRouter.get(
  "/lookup", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    res.json(await callerCard(typeof req.query.phone === "string" ? req.query.phone : ""));
  }),
);

// Someone to call, by name, number or order number (the Phone menu and the dial pad).
phoneCallsRouter.get(
  "/find", requireAdmin, requirePermission("orders.read"), validate(phoneCallFindQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    res.json({ items: await findToCall((req.query as unknown as { q: string }).q) });
  }),
);

// A number's whole history (orders, calls, confirmations, credit, problems, returns, checkouts, chats), newest first.
phoneCallsRouter.get(
  "/timeline", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : undefined;
    // Chat text only for staff who may read the inbox.
    res.json(await customerTimeline(typeof req.query.phone === "string" ? req.query.phone : "", limit, can(req.admin, "content.manage")));
  }),
);

// Parcels out for days without a result: call the customer before the parcel comes back.
phoneCallsRouter.get(
  "/parcels", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.json(await parcelsToCheck());
  }),
);

phoneCallsRouter.post(
  "/parcels/:orderId", requireAdmin, requirePermission("orders.read"), validate(parcelCheckSchema),
  asyncHandler(async (req, res) => {
    res.json(await recordParcelCheck(String(req.params.orderId), req.body.result, adminIdOf(req)));
  }),
);

// Numbers that rang unanswered and nobody has called back yet: the call-back list.
phoneCallsRouter.get(
  "/missed", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.json({ items: await missedCallsToReturn() });
  }),
);

// "I'm calling them back" (held for a while so two people don't call the same customer), letting go, and dismissing.
phoneCallsRouter.post(
  "/missed/:phone/claim", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    await claimCallback(String(req.params.phone), adminIdOf(req));
    res.json({ ok: true });
  }),
);

phoneCallsRouter.delete(
  "/missed/:phone/claim", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    await releaseCallback(String(req.params.phone), adminIdOf(req));
    res.json({ ok: true });
  }),
);

phoneCallsRouter.post(
  "/missed/:phone/dismiss", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    await dismissCallback(String(req.params.phone));
    res.json({ ok: true });
  }),
);

/** The money left on the IP number, for the Calls page. */
phoneCallsRouter.get(
  "/line-balance", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.json(await lineBalance());
  }),
);

// The Calls page: every call, filtered and searched, a page at a time.
/** Today's automatic confirmation calls, for the Calls page. */
phoneCallsRouter.get(
  "/auto-confirm/summary", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.json(await autoCallSummary());
  }),
);

phoneCallsRouter.get(
  "/log", requireAdmin, requirePermission("orders.read"), validate(phoneCallLogQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    res.json(await phoneCallLog(req.query as unknown as PhoneCallLogQuery, adminIdOf(req)));
  }),
);

// Call now live strip: who is on a call and today's totals (staff see their team's pace).
phoneCallsRouter.get(
  "/live", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.json(await phoneCallsLive());
  }),
);

phoneCallsRouter.get(
  "/stats", requireAdmin, requirePermission("audit.read"),
  asyncHandler(async (req, res) => {
    const to = typeof req.query.to === "string" ? new Date(req.query.to) : new Date();
    const from = typeof req.query.from === "string" ? new Date(req.query.from) : new Date(to.getTime() - 7 * 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) throw AppError.badRequest("Invalid date range");
    if (to.getTime() - from.getTime() > 366 * 86_400_000) throw AppError.badRequest("Pick a range of a year or less");
    res.json(await phoneCallStats(from, to));
  }),
);

// A call's recording, from IP Call BD through the server: the signed link never reaches the browser. Staff play their
// own calls; owners (audit.read) every call. Range requests pass through, so the player can seek.
phoneCallsRouter.get(
  "/:id/recording", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    const url = await recordingFor(String(req.params.id), adminIdOf(req), can(req.admin, "audit.read"));
    const range = typeof req.headers.range === "string" && /^bytes=\d*-\d*$/.test(req.headers.range) ? req.headers.range : undefined;
    const upstream = await fetch(url, { headers: range ? { Range: range } : {}, signal: AbortSignal.timeout(30_000) }).catch(() => {
      throw new AppError(502, "Couldn't reach IP Call BD for the recording — try again in a moment");
    });
    if (!upstream.ok || !upstream.body) throw AppError.notFound("IP Call BD didn't return the recording — it may be older than 90 days");
    res.status(upstream.status);
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    res.setHeader("Cache-Control", "private, max-age=3600");
    const reader = upstream.body.getReader();
    req.on("close", () => void reader.cancel().catch(() => undefined));
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) await new Promise((r) => res.once("drain", r));
    }
    res.end();
  }),
);

phoneCallsRouter.post(
  "/:id/answered", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    await markPhoneCallAnswered(String(req.params.id), adminIdOf(req));
    res.json({ ok: true });
  }),
);

// What was said on a call, by the person on it.
phoneCallsRouter.put(
  "/:id/note", requireAdmin, requirePermission("orders.read"), validate(phoneCallNoteSchema),
  asyncHandler(async (req, res) => {
    await setPhoneCallNote(String(req.params.id), adminIdOf(req), req.body.note);
    res.json({ ok: true });
  }),
);

phoneCallsRouter.patch(
  "/:id", requireAdmin, requirePermission("orders.read"), validate(finishPhoneCallSchema),
  asyncHandler(async (req, res) => {
    await finishPhoneCall(String(req.params.id), adminIdOf(req), req.body);
    res.json({ ok: true });
  }),
);

// How fast missed calls got called back, and by whom (owner, like the call report above).
phoneCallsRouter.get(
  "/callback-report", requireAdmin, requirePermission("audit.read"), validate(callbackReportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    res.json(await callbackReport((req.query as unknown as { days: number }).days));
  }),
);

// Taking calls (2026-12-09): calls on/off for me, who on the team has the line, and the server's watch on it.
phoneCallsRouter.get(
  "/presence", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    res.json(await presenceView(adminIdOf(req)));
  }),
);

phoneCallsRouter.put(
  "/presence", requireAdmin, requirePermission("orders.read"), validate(phoneCallAvailabilitySchema),
  asyncHandler(async (req, res) => {
    await setAvailability(adminIdOf(req), req.body.available);
    res.json({ ok: true });
  }),
);

// Every minute from a browser with the line registered (and whether it is on screen, where calls ring in the page).
phoneCallsRouter.post(
  "/presence/heartbeat", requireAdmin, requirePermission("orders.read"), validate(phoneCallHeartbeatSchema),
  asyncHandler(async (req, res) => {
    await recordHeartbeat(adminIdOf(req), req.body);
    res.json({ ok: true });
  }),
);

// Staff declined a ring in the browser: the server's seat on the line lets it go too.
phoneCallsRouter.post(
  "/rings/release", requireAdmin, requirePermission("orders.read"), validate(phoneCallRingReleaseSchema),
  asyncHandler(async (req, res) => {
    res.json({ released: releaseRing(req.body.callId) });
  }),
);

// This phone or computer gets a notification when a customer rings and the admin is closed.
phoneCallsRouter.get(
  "/push-key", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    res.json({ pushKey: await callPushKey(adminIdOf(req)) });
  }),
);

phoneCallsRouter.post(
  "/push-subscriptions", requireAdmin, requirePermission("orders.read"), validate(callPushSubscriptionSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await subscribeCallPush(adminIdOf(req), req.body, req.get("user-agent")));
  }),
);

phoneCallsRouter.post(
  "/push-subscriptions/remove", requireAdmin, requirePermission("orders.read"), validate(callPushUnsubscribeSchema),
  asyncHandler(async (req, res) => {
    await unsubscribeCallPush(adminIdOf(req), req.body.endpoint);
    res.json({ ok: true });
  }),
);

phoneCallsRouter.post(
  "/push-subscriptions/test", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    res.json(await sendTestCallPush(adminIdOf(req)));
  }),
);
