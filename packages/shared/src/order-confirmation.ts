import type { UnansweredCallMessage } from "./unanswered-call";
import { z } from "zod";

/**
 * Customer confirmation calls (Order Operations plan, phase 3). An unconfirmed order stays PENDING — no new order status —
 * and every call is one append-only attempt with an outcome. "I'll confirm tomorrow" is a callback, never a confirmation.
 * Unanswered calls are retried on a schedule; a wrong number, too many unanswered calls or an order left too long goes
 * to the Escalated queue, where an owner or manager decides. Nothing here cancels an order on its own — unless the store
 * turns on "cancel after the last unanswered call" (owner, 2026-12-20), and then only an order with no money taken and
 * no parcel booked.
 */

export const CONFIRMATION_OUTCOMES = [
  "CONFIRMED",
  "NO_ANSWER",
  "SWITCHED_OFF",
  "BUSY",
  "CALLBACK_REQUESTED",
  "WILL_CONFIRM_LATER",
  "WRONG_NUMBER",
  "DECLINED",
  "OTHER",
] as const;
export type ConfirmationOutcome = (typeof CONFIRMATION_OUTCOMES)[number];

export const CONFIRMATION_OUTCOME_LABELS: Record<ConfirmationOutcome, string> = {
  CONFIRMED: "Confirmed",
  NO_ANSWER: "No answer",
  SWITCHED_OFF: "Phone off",
  BUSY: "Busy",
  CALLBACK_REQUESTED: "Call back later",
  WILL_CONFIRM_LATER: "Will confirm later",
  WRONG_NUMBER: "Wrong number",
  DECLINED: "Declined",
  OTHER: "Other",
};

/** The customer wasn't reached: these count toward the retry limit. */
export const UNREACHED_OUTCOMES: readonly ConfirmationOutcome[] = ["NO_ANSWER", "SWITCHED_OFF", "BUSY"];
/** The customer was reached and set a time: a callback time is required. */
export const CALLBACK_OUTCOMES: readonly ConfirmationOutcome[] = ["CALLBACK_REQUESTED", "WILL_CONFIRM_LATER"];

export const CONFIRMATION_ESCALATION_REASONS = ["UNREACHED_LIMIT", "WRONG_NUMBER", "STALE"] as const;
export type ConfirmationEscalationReason = (typeof CONFIRMATION_ESCALATION_REASONS)[number];
export const CONFIRMATION_ESCALATION_LABELS: Record<ConfirmationEscalationReason, string> = {
  UNREACHED_LIMIT: "Not reached after every try",
  WRONG_NUMBER: "Wrong number",
  STALE: "Unconfirmed too long",
};

/** Per-store settings (StoreSetting), each with the plan's default. */
export interface ConfirmationPolicy {
  /** Unanswered calls before the order is escalated (plan: 4). */
  maxUnreached: number;
  /** Hours an order may stay unconfirmed before it is escalated (plan: 72). */
  escalateAfterHours: number;
  /** Minutes until the suggested retry after the 1st and 2nd unanswered call (plan: 120). */
  retryMinutes: number;
  /** Store-local hour of the next-day retry from the 3rd unanswered call on (plan: 10). */
  nextDayHour: number;
  /** A new order nobody has called goes before older ones for this many minutes (0 = oldest first). */
  freshMinutes: number;
  /** Minutes a new order waits for the customer to confirm from the SMS link before anyone calls. */
  linkWaitMinutes: number;
  /** The last unanswered call cancels the order instead of escalating it (off unless the store turns it on). */
  cancelUnreached?: boolean;
}
export const DEFAULT_CONFIRMATION_POLICY: ConfirmationPolicy = { maxUnreached: 4, escalateAfterHours: 72, retryMinutes: 120, nextDayHour: 10, freshMinutes: 60, linkWaitMinutes: 15, cancelUnreached: false };

/** The cancel reason written on an order that nobody answered for. */
export function unreachedCancelNote(calls: number): string {
  return `Not reached after ${calls} call${calls === 1 ? "" : "s"} — cancelled automatically`;
}

/** The claim on "Take next call" — one operator at a time, released by recording the call or after this long. */
export const CONFIRMATION_CLAIM_MINUTES = 15;

/** The wall-clock parts of an instant in an IANA timezone. */
function zonedParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(at)
    .reduce<Record<string, number>>((acc, p) => (p.type === "literal" ? acc : { ...acc, [p.type]: Number(p.value) }), {});
  return { year: parts.year!, month: parts.month!, day: parts.day!, hour: parts.hour! % 24, minute: parts.minute!, second: parts.second! };
}

/** The instant at `hour`:00 store time, `dayOffset` days after `now`'s store-calendar day. */
function dayAt(now: Date, timeZone: string, dayOffset: number, hour: number): Date {
  const p = zonedParts(now, timeZone);
  const wallUtc = Date.UTC(p.year, p.month - 1, p.day + dayOffset, hour, 0, 0);
  // The zone's offset at that wall time, found by reading the wall time back (exact outside a DST jump).
  const back = zonedParts(new Date(wallUtc), timeZone);
  const offset = Date.UTC(back.year, back.month - 1, back.day, back.hour, back.minute, back.second) - wallUtc;
  return new Date(wallUtc - offset);
}

/** The instant at `hour`:00 store time on the day after `now` (store calendar). */
export function nextDayAt(now: Date, timeZone: string, hour: number): Date {
  return dayAt(now, timeZone, 1, hour);
}

/** Store-local hours customers are called in (the softphone asks before calling outside them, owner 2026-12-02). */
export const CALLING_HOURS = { from: 9, until: 21 } as const;

const clampToCallingHours = (hour: number) => Math.min(Math.max(hour, CALLING_HOURS.from), CALLING_HOURS.until - 1);

/** `at` if it falls inside calling hours; otherwise the next calling morning at `morningHour` (an early hour → the same
 * day, a late one → the next day). */
export function withinCallingHours(at: Date, timeZone: string, morningHour: number = DEFAULT_CONFIRMATION_POLICY.nextDayHour): Date {
  const { hour } = zonedParts(at, timeZone);
  if (hour >= CALLING_HOURS.from && hour < CALLING_HOURS.until) return at;
  return dayAt(at, timeZone, hour < CALLING_HOURS.from ? 0 : 1, clampToCallingHours(morningHour));
}

/** Outgoing calls needed in an hour before its answer rate is trusted. */
const MIN_CALLS_FOR_BEST_HOUR = 20;

/** The calling hour customers answer most (from the call log's answer rate by store-local hour), or null while the log
 * is too thin to tell. Ties go to the earlier hour. */
export function bestCallingHour(byHour: ReadonlyArray<{ hour: number; calls: number; answered: number }>): number | null {
  let best: { hour: number; rate: number } | null = null;
  for (const h of byHour) {
    if (h.hour < CALLING_HOURS.from || h.hour >= CALLING_HOURS.until || h.calls < MIN_CALLS_FOR_BEST_HOUR) continue;
    const rate = h.answered / h.calls;
    if (!best || rate > best.rate || (rate === best.rate && h.hour < best.hour)) best = { hour: h.hour, rate };
  }
  return best?.hour ?? null;
}

/**
 * The suggested retry after an unanswered call: +retryMinutes after the 1st and 2nd, then the next day at nextDayHour —
 * never outside calling hours (a retry that would land at night moves to the next calling morning). `unreachedAfter`
 * counts this call. The operator may pick another time.
 */
export function suggestedRetryAt(unreachedAfter: number, now: Date, timeZone: string, policy: ConfirmationPolicy = DEFAULT_CONFIRMATION_POLICY): Date {
  if (unreachedAfter <= 2) return withinCallingHours(new Date(now.getTime() + policy.retryMinutes * 60_000), timeZone, policy.nextDayHour);
  return nextDayAt(now, timeZone, clampToCallingHours(policy.nextDayHour));
}

/** What an attempt does to the order's confirmation state. Pure — the service applies it inside the order's lock. */
export interface ConfirmationEffect {
  /** New unanswered count (only unanswered outcomes add one). */
  unreached: number;
  /** The next callback (Order.followUpAt); null clears it. */
  followUpAt: Date | null;
  /** Escalate now, and why (null: no change to escalation). */
  escalate: ConfirmationEscalationReason | null;
  /** Hand off to the order state machine. */
  transition: "CONFIRMED" | "CANCELLED" | null;
  /** The cancel is the store's unanswered-calls rule, not a customer's "no": the service checks the order is safe to
   * cancel (no money taken, no parcel) and escalates instead when it is not. */
  unreachedCancel?: boolean;
}

export function confirmationEffect(
  input: { outcome: ConfirmationOutcome; callbackAt?: Date | null },
  state: { unreached: number; extraAttempts: number },
  ctx: { now: Date; timeZone: string; policy: ConfirmationPolicy },
): ConfirmationEffect {
  const { outcome } = input;
  if (outcome === "CONFIRMED") return { unreached: state.unreached, followUpAt: null, escalate: null, transition: "CONFIRMED" };
  if (outcome === "DECLINED") return { unreached: state.unreached, followUpAt: null, escalate: null, transition: "CANCELLED" };
  if (outcome === "WRONG_NUMBER") return { unreached: state.unreached, followUpAt: null, escalate: "WRONG_NUMBER", transition: null };
  if (UNREACHED_OUTCOMES.includes(outcome)) {
    const unreached = state.unreached + 1;
    if (unreached >= ctx.policy.maxUnreached + state.extraAttempts) {
      if (ctx.policy.cancelUnreached) return { unreached, followUpAt: null, escalate: null, transition: "CANCELLED", unreachedCancel: true };
      return { unreached, followUpAt: null, escalate: "UNREACHED_LIMIT", transition: null };
    }
    return { unreached, followUpAt: input.callbackAt ?? suggestedRetryAt(unreached, ctx.now, ctx.timeZone, ctx.policy), escalate: null, transition: null };
  }
  // Callback / will-confirm-later (time required) and Other (time optional): the customer was reached.
  return { unreached: state.unreached, followUpAt: input.callbackAt ?? null, escalate: null, transition: null };
}

/** "Call again" within this long of an unanswered call is the same try, not one more towards the limit. */
export const SAME_TRY_MS = 15 * 60_000;
/** An unanswered browser call writes itself down with this note; a person tapping what happened within SAME_CALL_MS of it
 * describes that same call. */
export const BROWSER_CALL_NOTE = "Browser call";
export const SAME_CALL_MS = 3 * 60_000;

export const recordConfirmationAttemptSchema = z
  .object({
    outcome: z.enum(CONFIRMATION_OUTCOMES),
    note: z.string().trim().max(500).optional(),
    callbackAt: z.coerce.date().optional(),
    /** Called again straight after an unanswered call: the two count as one try (SAME_TRY_MS). */
    redial: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (CALLBACK_OUTCOMES.includes(v.outcome) && !v.callbackAt) ctx.addIssue({ code: "custom", path: ["callbackAt"], message: "Pick when to call back" });
    if ((v.outcome === "OTHER" || v.outcome === "DECLINED") && (v.note ?? "").length < 3) {
      ctx.addIssue({ code: "custom", path: ["note"], message: v.outcome === "DECLINED" ? "Say why the customer declined" : "Add a note about the call" });
    }
    if (v.callbackAt && v.outcome !== "OTHER" && !CALLBACK_OUTCOMES.includes(v.outcome) && !UNREACHED_OUTCOMES.includes(v.outcome)) {
      ctx.addIssue({ code: "custom", path: ["callbackAt"], message: "This outcome takes no callback time" });
    }
  });
export type RecordConfirmationAttemptInput = z.infer<typeof recordConfirmationAttemptSchema>;

/** Owner / manager decisions on an escalated order, and assigning an order's calls to an operator. */
export const confirmationDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assign"), assigneeId: z.string().cuid().nullable() }),
  /** One more try past the limit: escalation lifted, the limit raised by one, a reprieve on the age rule. */
  z.object({ action: z.literal("retry"), reason: z.string().trim().min(3).max(300), callbackAt: z.coerce.date().optional() }),
  /** The phone was corrected (via the order's details): escalation lifted, unanswered count back to 0. */
  z.object({ action: z.literal("phone_fixed"), reason: z.string().trim().min(3).max(300) }),
]);
export type ConfirmationDecisionInput = z.infer<typeof confirmationDecisionSchema>;

/** "Take next call", from calling mode: the orders this operator skipped in this run are never handed back. */
export const takeNextConfirmationSchema = z.object({ skip: z.array(z.string().min(1).max(64)).max(200).optional() }).default({});
export type TakeNextConfirmationInput = z.infer<typeof takeNextConfirmationSchema>;

/** Calling mode's "your day": this operator's confirmation calls today (store day). */
export interface MyCallingDay {
  calls: number;
  confirmed: number;
  cancelled: number;
  /** Incomplete orders this operator turned into orders today. */
  leadsOrdered: number;
}

export interface ConfirmationAttemptRow {
  id: string;
  outcome: ConfirmationOutcome;
  note: string | null;
  callbackAt: string | null;
  createdAt: string;
  admin: { id: string; name: string } | null;
}

/** The order's confirmation state, as the call panel shows it. */
export interface OrderConfirmationState {
  attempts: ConfirmationAttemptRow[];
  unreached: number;
  /** maxUnreached + extra tries granted. */
  limit: number;
  callbackAt: string | null;
  escalatedAt: string | null;
  escalationReason: ConfirmationEscalationReason | null;
  /** Escalated by age right now (unconfirmed longer than the policy allows, no reprieve). */
  staleEscalated: boolean;
  assignee: { id: string; name: string } | null;
  claimedBy: { id: string; name: string } | null;
  claimExpiresAt: string | null;
  /** The suggested retry if the next call goes unanswered (for the panel's default). */
  suggestedRetryAt: string;
  policy: ConfirmationPolicy;
  /** The message to send when nobody answers; null once the order isn't waiting for confirmation. */
  unansweredMessage: UnansweredCallMessage | null;
}

/**
 * Who to call next in Call now ("Take next call" / Start calling): a new order nobody has called first (the customer
 * still has the phone in hand: the sooner the call, the more of them answer), then a due callback, then the
 * older order (closer to the age escalation), with the order's value as a nudge — ৳500 counts as an hour of age, up to
 * ten hours. Higher is sooner.
 */
export function callPriority(order: { followUpAt: Date | null; createdAt: Date; total: number; callAttempts: number }, now: Date, freshMinutes: number = DEFAULT_CONFIRMATION_POLICY.freshMinutes): number {
  const due = order.followUpAt !== null && order.followUpAt.getTime() <= now.getTime() ? 100 : 0;
  const ageHours = Math.min(72, Math.max(0, (now.getTime() - order.createdAt.getTime()) / 3_600_000));
  const value = Math.min(10, Math.max(0, order.total) / 500);
  // Above everything else (a due callback is at most 100 + 72 + 10). By attempts, not by callback time: the wait for the
  // confirm link sets one on an order nobody has called.
  if (order.callAttempts === 0 && ageHours * 60 < freshMinutes) return 200 + value;
  return due + ageHours + value;
}
