import { z } from "zod";
import { isBdMobileLocal, normalizeBdPhone } from "./country/bd";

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


export interface PhoneCallEntry {
  id: string;
  direction: "OUT" | "IN";
  phone: string;
  orderId: string | null;
  adminName: string | null;
  result: PhoneCallResult;
  startedAt: string;
  durationSec: number | null;
}

/** Who is calling: the customer behind a number (incoming caller ID). */
export interface CallerLookup {
  phone: string;
  customerName: string | null;
  orderCount: number;
  lastOrder: { id: string; orderNumber: string; status: string; total: number; createdAt: string } | null;
}

export interface PhoneCallStats {
  from: string;
  to: string;
  totals: { calls: number; answered: number; talkSec: number };
  byStaff: Array<{ adminId: string | null; name: string; calls: number; answered: number; talkSec: number; confirmed: number }>;
  /** Outgoing calls by store-local hour (0–23): how many and how many answered. */
  byHour: Array<{ hour: number; calls: number; answered: number }>;
}

/**
 * A phone as the IP Call BD line dials it and as calls are logged: Bangladesh numbers in their local 11-digit form
 * (01XXXXXXXXX), whatever way they were stored (+880…, 880…, spaces, dashes). Anything else keeps its digits.
 * Returns null when nothing dialable is left.
 */
export function dialableNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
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
}
