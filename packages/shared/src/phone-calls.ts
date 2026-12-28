import { z } from "zod";
import { isBdMobileLocal, normalizeBdPhone, toAsciiDigits } from "./country/bd";
import { formatVariantLabel } from "./config/product-types";
import type { DeliveryScore } from "./types";

/** Calls made or taken in the admin's browser softphone (IP Call BD). See apps/api modules/phone-calls. */

/** ELSEWHERE: an incoming ring another browser on the line answered (not a missed call). */
export const PHONE_CALL_RESULTS = ["RINGING", "ANSWERED", "NO_ANSWER", "BUSY", "FAILED", "CANCELLED", "MISSED", "DECLINED", "ELSEWHERE"] as const;
export type PhoneCallResult = (typeof PHONE_CALL_RESULTS)[number];

export const PHONE_CALL_RESULT_LABELS: Readonly<Record<PhoneCallResult, string>> = {
  RINGING: "Ringing",
  ANSWERED: "Answered",
  NO_ANSWER: "No answer",
  BUSY: "Busy",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
  MISSED: "Missed",
  DECLINED: "Declined",
  ELSEWHERE: "Answered by a colleague",
};

/** How long an outgoing call must ring before hanging up counts as "no answer" rather than a mis-tap. */
export const NO_ANSWER_MIN_RINGING_MS = 20_000;

export const startPhoneCallSchema = z.object({
  direction: z.enum(["OUT", "IN"]),
  phone: z.string().trim().min(3).max(32),
  orderId: z.string().min(1).max(64).optional(),
});
export type StartPhoneCallInput = z.infer<typeof startPhoneCallSchema>;

export const finishPhoneCallSchema = z.object({
  result: z.enum(PHONE_CALL_RESULTS).exclude(["RINGING"]),
  sipCode: z.number().int().min(100).max(699).optional(),
  /** The call was answered (sets answeredAt now unless already set). */
  answered: z.boolean().optional(),
  /** An incoming call: the caller's order found by caller ID, so the call shows on that order. */
  orderId: z.string().min(1).max(64).optional(),
});
export type FinishPhoneCallInput = z.infer<typeof finishPhoneCallSchema>;

/** A line about what was said, by the person who made or took the call. Empty clears it. */
export const phoneCallNoteSchema = z.object({ note: z.string().trim().max(500) });
export type PhoneCallNoteInput = z.infer<typeof phoneCallNoteSchema>;

/** A number that rang, nobody answered, and nobody has called back or reached since (GET /api/phone-calls/missed). */
export interface MissedCallEntry {
  phone: string;
  /** The latest unanswered ring and how many rings since the last contact. */
  lastRangAt: string;
  rings: number;
  /** The first of those rings: how long the customer has been waiting. */
  firstRangAt: string;
  /** Who said "I'm calling them back", while that still holds (it lapses; see the API's CALLBACK_CLAIM_MS). */
  claimedBy: { adminId: string; name: string } | null;
  claimedAt: string | null;
  customerName: string | null;
  orderId: string | null;
  orderNumber: string | null;
  orderStatus: string | null;
  items: string[];
}


export interface PhoneCallEntry {
  id: string;
  direction: "OUT" | "IN";
  phone: string;
  orderId: string | null;
  adminName: string | null;
  result: PhoneCallResult;
  startedAt: string;
  durationSec: number | null;
  note: string | null;
  /** IP Call BD kept a recording of it: GET /api/phone-calls/:id/recording plays it (staff hear their own calls; owners all). */
  recording: boolean;
}

/** One row of the Calls page (GET /api/phone-calls/log): a call with who made it and whose number it was. */
export interface PhoneCallLogEntry extends PhoneCallEntry {
  /** Who made or took it; null for a ring nobody answered. */
  adminId: string | null;
  orderNumber: string | null;
  /** The call's order's customer, else the latest order's customer on this number. */
  customerName: string | null;
  /** What that order is for, one line each: "Oxford Shirt · M / Black × 2". */
  items: string[];
}

/** GET /api/phone-calls/find?q= — someone to call, by name, number or order number. */
export interface CallFindEntry {
  phone: string;
  customerName: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  items: string[];
  lastCall: { startedAt: string; direction: "OUT" | "IN"; result: PhoneCallResult } | null;
}

export const phoneCallFindQuerySchema = z.object({ q: z.string().trim().min(2).max(80) });

/** An order's lines as staff say them on a call. */
export function orderItemLines(items: Array<{ productNameSnapshot: string; sizeSnapshot: string; colorSnapshot: string; quantity: number }>): string[] {
  return items.map((i) => [i.productNameSnapshot, formatVariantLabel(i.sizeSnapshot, i.colorSnapshot)].filter(Boolean).join(" · ") + (i.quantity > 1 ? ` × ${i.quantity}` : ""));
}

export interface PhoneCallLogPage {
  items: PhoneCallLogEntry[];
  /** Pass back as `cursor` for older calls; null at the end. */
  nextCursor: string | null;
}

/** The Calls page's filters. `admin` is an admin id or "me"; `q` matches a phone, a customer name or an order number. */
export const phoneCallLogQuerySchema = z.object({
  direction: z.enum(["IN", "OUT"]).optional(),
  result: z.enum(PHONE_CALL_RESULTS).optional(),
  admin: z.string().trim().min(1).max(64).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().trim().max(80).optional(),
  cursor: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type PhoneCallLogQuery = z.infer<typeof phoneCallLogQuerySchema>;

/** GET /api/phone-calls/callback-report?days= — how fast missed calls got called back (owner and managers). */
export const callbackReportQuerySchema = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) });
export interface CallbackReport {
  days: number;
  /** Numbers that rang unanswered (one case until someone calls back, however often they rang). */
  missed: number;
  calledBack: number;
  /** Called back within 30 minutes. */
  within30m: number;
  /** Median wait from the first unanswered ring to the call back, in minutes. Null: no call backs. */
  medianWaitMinutes: number | null;
  /** The customer rang again and someone picked up before anyone called back. */
  theyGotThrough: number;
  /** Taken off the call-back list without a call. */
  dismissed: number;
  /** Still waiting for a call back. */
  waiting: number;
  byAdmin: Array<{ adminId: string; name: string; calledBack: number; medianWaitMinutes: number }>;
}

/** Who is calling: the customer behind a number (incoming caller ID). */
export interface CallerLookup {
  phone: string;
  customerName: string | null;
  orderCount: number;
  lastOrder: { id: string; orderNumber: string; status: string; total: number; createdAt: string } | null;
}

/** Why a caller is most likely calling, read from their orders, checkout and chats — a hint for staff, never an action. */
export const CALLER_REASONS = [
  "CONFIRM", // an order waiting for its confirmation call
  "WHERE_IS_PARCEL", // a parcel on the way
  "AFTER_DELIVERY", // delivered in the last 7 days: size, exchange, a problem
  "RETURNED", // a parcel came back in the last 14 days
  "FINISH_ORDER", // started checkout and stopped
  "FROM_CHAT", // no order, but a WhatsApp / Messenger / Instagram chat
  "REPEAT_BUYER", // bought before, nothing open
  "NEW", // never seen
] as const;
export type CallerReason = (typeof CALLER_REASONS)[number];

export const CALLER_REASON_LABELS: Readonly<Record<CallerReason, string>> = {
  CONFIRM: "Order to confirm",
  WHERE_IS_PARCEL: "Asking about a parcel",
  AFTER_DELIVERY: "Just received an order",
  RETURNED: "A parcel came back",
  FINISH_ORDER: "Stopped at checkout",
  FROM_CHAT: "Messaged us",
  REPEAT_BUYER: "Bought before",
  NEW: "New number",
};

/** Someone the business knows who is not a customer: shown instead of the customer card. */
export type CallerContactKind = "STAFF" | "SUPPLIER" | "PARTNER";

export interface CallerOrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  total: number;
  createdAt: string;
  customerName: string;
  /** The courier's own word for where the parcel is (Steadfast status), when booked. */
  courierStatus: string | null;
  courierTrackingLink: string | null;
  /** The number called is this order's other number, not its main one. */
  viaAltPhone: boolean;
  /** What was ordered, one line each. */
  items: string[];
  /** The same lines with their picture, to read back on the call. */
  lines: CallerItemLine[];
  /** Where it goes, and how it is paid. */
  address: { line: string; area: string; district: string };
  paymentMethod: string;
}

/** One product on the call card: what the customer chose, with its picture. */
export interface CallerItemLine {
  name: string;
  size: string;
  color: string;
  quantity: number;
  /** Per piece; null on an order line (the order's total is what is read out). */
  price: number | null;
  imageUrl: string | null;
}

/** Everything staff see when a number rings or is dialled (GET /api/phone-calls/lookup). Extends CallerLookup. */
export interface CallerCard extends CallerLookup {
  /** "Grameenphone", "Robi", … from the prefix. */
  operator: string | null;
  /** Staff, supplier or partner with this number. Their name only — no balances on the call card. */
  contact: { kind: CallerContactKind; name: string } | null;
  /** Different names ordered with this number (a family phone): more than one means "ask who is calling". */
  names: string[];
  /** The customer account with this number, when there is one. */
  customerId: string | null;
  /** The ERP's own customer tags (VIP, REPEAT, SUSPICIOUS, COD_RISK, …) and the reasons behind any risk tag. */
  tags: string[];
  riskSignals: string[];
  stats: { delivered: number; returned: number; cancelled: number; open: number; spent: number; firstOrderAt: string | null };
  /** The number's courier record (Steadfast and the other couriers), as last stored — the same record every page shows
   * for this number, with or without a customer account. Never fetched during a call. */
  courierScore: DeliveryScore | null;
  storeCredit: number;
  /** Notes staff wrote on the customer (Customer.adminNotes). */
  note: string | null;
  /** Where the last order went. */
  lastPlace: { district: string; area: string } | null;
  /** Orders not yet delivered, cancelled or returned — newest first. */
  openOrders: CallerOrderSummary[];
  /** The latest finished orders (up to 3). */
  recentOrders: CallerOrderSummary[];
  reason: { kind: CallerReason; orderId: string | null };
  /** An unfinished checkout with this number. */
  lead: {
    id: string;
    value: number;
    lastActivityAt: string;
    /** What they typed before leaving: the name, the bag and as much of the address as they gave. */
    name: string | null;
    items: CallerItemLine[];
    address: { line: string | null; area: string | null; district: string | null };
  } | null;
  /** The latest chat with this number. */
  conversation: { id: string; channel: string; lastMessageAt: string | null } | null;
  /** Calls from or to this number today (store time) and the last one before this. */
  callsToday: number;
  lastCall: { startedAt: string; direction: "OUT" | "IN"; result: PhoneCallResult; adminName: string | null } | null;
}

export interface PhoneCallStats {
  from: string;
  to: string;
  totals: { calls: number; answered: number; talkSec: number };
  byStaff: Array<{ adminId: string | null; name: string; calls: number; answered: number; talkSec: number; confirmed: number }>;
  /** Outgoing calls by store-local hour (0–23): how many and how many answered. */
  byHour: Array<{ hour: number; calls: number; answered: number }>;
  /** Incoming calls by store-local hour (0–23): how many rang and how many nobody answered — when to have someone on the phone. */
  incomingByHour: Array<{ hour: number; calls: number; missed: number }>;
  /** Incoming calls in the period: how many rang, how many were missed. */
  incoming: { calls: number; missed: number };
}

/**
 * A phone as the IP Call BD line dials it and as calls are logged: Bangladesh numbers in their local 11-digit form
 * (01XXXXXXXXX), whatever way they were stored (+880…, 880…, spaces, dashes). Anything else keeps its digits.
 * Returns null when nothing dialable is left.
 */
export function dialableNumber(raw: string): string | null {
  const digits = toAsciiDigits(raw).replace(/\D/g, "");
  if (!digits) return null;
  const local = normalizeBdPhone(raw);
  return isBdMobileLocal(local) ? local : digits;
}

/** Team page: an admin's own IP Call BD line. `null` clears it (the store line applies again); an omitted password keeps
 * the saved one. */
export const adminPhoneLineSchema = z.object({
  extension: z.string().trim().regex(/^\d{2,10}$/, "Extension is digits only").nullable(),
  password: z.string().min(1).max(128).nullable().optional(),
});
export type AdminPhoneLineInput = z.infer<typeof adminPhoneLineSchema>;

/** Call now's live strip: who is on a call right now and how today is going. */
export interface PhoneCallsLive {
  onCall: Array<{ adminId: string | null; name: string; phone: string; customerName: string | null; since: string }>;
  today: { calls: number; answered: number; talkSec: number };
  byStaff: Array<{ adminId: string | null; name: string; calls: number; answered: number }>;
  /** Numbers that rang unanswered in the last 30 days and are not yet called back or dismissed. */
  missedOpen: number;
  /** Parcels out for days without a result (Calls > Parcels). */
  parcelsToCheck: number;
}

/**
 * One line of a customer's history by phone number (GET /api/phone-calls/timeline): orders, status changes,
 * confirmation calls, softphone calls, store credit, reported problems, returns and exchanges, unfinished checkouts
 * and chat messages — newest first. Shown on the caller card, the order page and the customer page.
 */
export const CUSTOMER_TIMELINE_KINDS = ["ORDER", "STATUS", "CONFIRM", "CALL", "CREDIT", "ISSUE", "RETURN", "LEAD", "CHAT"] as const;
export type CustomerTimelineKind = (typeof CUSTOMER_TIMELINE_KINDS)[number];

export interface CustomerTimelineEvent {
  id: string;
  kind: CustomerTimelineKind;
  at: string;
  orderId: string | null;
  orderNumber: string | null;
  /** The event's own word: an order status, a call result, a confirmation outcome, a credit type, an issue kind,
   * RETURN / EXCHANGE, a lead status, a chat channel. */
  code: string | null;
  /** Money moved or at stake (order total, credit, lead value). Credit is signed: + added, − used. */
  amount: number | null;
  /** Free text: a note, a reason, a message (cut to 160 characters). */
  text: string | null;
  /** Staff who did it, when known. */
  by: string | null;
  /** IN / OUT for calls and chat. */
  direction: "IN" | "OUT" | null;
  /** A call with a recording on IP Call BD (play it by the call's id, the part of `id` after "c:"). */
  recording?: boolean;
  durationSec: number | null;
}

export interface CustomerTimeline {
  phone: string;
  events: CustomerTimelineEvent[];
  /** More history exists than was returned. */
  more: boolean;
}

/**
 * Taking calls (2026-12-09): each admin turns incoming calls on or off for themselves, and each phone or computer can
 * be rung by a notification when the admin is closed (the server watches the line, modules/phone-calls/line-watcher).
 */
export const phoneCallAvailabilitySchema = z.object({ available: z.boolean() });
export type PhoneCallAvailabilityInput = z.infer<typeof phoneCallAvailabilitySchema>;

/** A browser with the line: still registered, and whether the admin is looking at it (then it rings in the page). */
export const phoneCallHeartbeatSchema = z.object({ registered: z.boolean(), onScreen: z.boolean() });
export type PhoneCallHeartbeatInput = z.infer<typeof phoneCallHeartbeatSchema>;

/** A browser declined a ring: the server's own seat on the line lets it go too (its SIP Call-ID, the same on every phone). */
export const phoneCallRingReleaseSchema = z.object({ callId: z.string().trim().min(1).max(300) });
export type PhoneCallRingReleaseInput = z.infer<typeof phoneCallRingReleaseSchema>;

/** A device's push subscription for call notifications (PushSubscription.toJSON()). */
export const callPushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export type CallPushSubscriptionInput = z.infer<typeof callPushSubscriptionSchema>;
export const callPushUnsubscribeSchema = z.object({ endpoint: z.string().url().max(1000) });

/** The server's watch on the store line: off (not set up / switched off), connecting, watching, or why it stopped. */
export type LineWatchState = "off" | "connecting" | "watching" | "failed" | "single-device";

export interface PhoneCallPresenceView {
  me: { available: boolean };
  /** The server's watch on the store line (rings phones by notification, logs calls when nobody has the admin open). */
  line: { state: LineWatchState; detail: string | null };
  /** The VAPID public key for call notifications; empty when push is not set up yet (the first subscribe sets it up). */
  pushKey: string;
  /** Everyone who can take calls: on or off, and whether a browser of theirs has the line right now. */
  team: Array<{ adminId: string; name: string; available: boolean; online: boolean; devices: number }>;
}
