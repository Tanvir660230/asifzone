import type { AdminPhoneLineInput, CallPushSubscriptionInput, PhoneCallHeartbeatInput, PhoneCallPresenceView, CallbackReport, CallFindEntry, CallerCard, CustomerTimeline, MissedCallEntry, ParcelCheckResult, ParcelsToCheck, FinishPhoneCallInput, PhoneCallEntry, PhoneCallLogPage, PhoneCallResult, PhoneCallStats, PhoneCallsLive, StartPhoneCallInput } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";

/** The browser softphone's call log (apps/api modules/phone-calls). */

export function startPhoneCall(input: StartPhoneCallInput) {
  return apiFetch<{ id: string }>("/api/phone-calls", { method: "POST", body: input });
}

export function markPhoneCallAnswered(id: string) {
  return apiFetch<{ ok: true }>(`/api/phone-calls/${id}/answered`, { method: "POST" });
}

export function finishPhoneCall(id: string, input: FinishPhoneCallInput, { keepalive = false } = {}) {
  return apiFetch<{ ok: true }>(`/api/phone-calls/${id}`, { method: "PATCH", body: input, keepalive });
}

export function listOrderCalls(orderId: string) {
  return apiFetch<{ items: PhoneCallEntry[] }>(`/api/phone-calls?orderId=${encodeURIComponent(orderId)}`);
}

export function lookupCaller(phone: string) {
  return apiFetch<CallerCard>(`/api/phone-calls/lookup?phone=${encodeURIComponent(phone)}`);
}

/** Someone to call, by name, number (any form) or order number. */
export function findToCall(q: string, { signal }: { signal?: AbortSignal } = {}) {
  return apiFetch<{ items: CallFindEntry[] }>(`/api/phone-calls/find?q=${encodeURIComponent(q)}`, { signal });
}

export function getCustomerTimeline(phone: string, limit = 20) {
  return apiFetch<CustomerTimeline>(`/api/phone-calls/timeline?phone=${encodeURIComponent(phone)}&limit=${limit}`);
}

export function getMissedCalls() {
  return apiFetch<{ items: MissedCallEntry[] }>("/api/phone-calls/missed");
}

export const parcelsToCheckKey = ["phone-calls-parcels"] as const;

/** Parcels out for days without a result, to call before they come back (Calls > Parcels). */
export function getParcelsToCheck() {
  return apiFetch<ParcelsToCheck>("/api/phone-calls/parcels");
}

export function recordParcelCheck(orderId: string, result: ParcelCheckResult) {
  // keepalive: tapping WhatsApp leaves the page as this is sent.
  return apiFetch<{ nextAt: string | null }>(`/api/phone-calls/parcels/${orderId}`, { method: "POST", body: { result }, keepalive: true });
}

export function setCallNote(id: string, note: string) {
  return apiFetch<{ ok: true }>(`/api/phone-calls/${id}/note`, { method: "PUT", body: { note } });
}

export function getCallStats(from: string, to: string) {
  return apiFetch<PhoneCallStats>(`/api/phone-calls/stats?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}

export function setAdminPhoneLine(adminId: string, input: AdminPhoneLineInput) {
  return apiFetch<{ sipExtension: string | null; hasSipPassword: boolean }>(`/api/auth/admins/${adminId}/phone-line`, { method: "PATCH", body: input });
}

export const callsLiveKey = ["phone-calls-live"] as const;

export function getCallsLive() {
  return apiFetch<PhoneCallsLive>("/api/phone-calls/live");
}

/** Today's automatic confirmation calls (IP Call BD voice calls). */
export interface AutoCallSummary {
  on: boolean;
  /** On, with the voice file and API key set. */
  ready: boolean;
  dailyLimit: number;
  today: { called: number; confirmed: number; wantsCall: number; noAnswer: number; noReply: number; failed: number };
}

export const autoCallSummaryKey = ["phone-calls-auto-confirm"] as const;

export function getAutoCallSummary() {
  return apiFetch<AutoCallSummary>("/api/phone-calls/auto-confirm/summary");
}

/** The money left on the IP number (IP Call BD charges calls to it). */
export interface LineBalance {
  configured: boolean;
  number: string | null;
  /** Null when it could not be read. */
  balance: number | null;
  checkedAt: string | null;
  lowBelow: number;
  low: boolean;
}

export const lineBalanceKey = ["phone-calls-line-balance"] as const;

export function getLineBalance() {
  return apiFetch<LineBalance>("/api/phone-calls/line-balance");
}

export interface CallLogFilters {
  direction?: "IN" | "OUT";
  result?: PhoneCallResult;
  /** An admin id, or "me". */
  admin?: string;
  from?: string;
  q?: string;
}

/** The Calls page: every call, newest first, a page at a time. */
export function getCallLog(filters: CallLogFilters, cursor?: string, limit = 50) {
  const params = new URLSearchParams({ limit: String(limit) });
  for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
  if (cursor) params.set("cursor", cursor);
  return apiFetch<PhoneCallLogPage>(`/api/phone-calls/log?${params.toString()}`);
}

/** "I'm calling them back": holds a missed number for a while so nobody else calls the same customer. */
export function claimCallback(phone: string) {
  return apiFetch<{ ok: true }>(`/api/phone-calls/missed/${encodeURIComponent(phone)}/claim`, { method: "POST" });
}

export function releaseCallback(phone: string) {
  return apiFetch<{ ok: true }>(`/api/phone-calls/missed/${encodeURIComponent(phone)}/claim`, { method: "DELETE" });
}

/** Off the call-back list without a call; a later ring puts it back. */
export function dismissCallback(phone: string) {
  return apiFetch<{ ok: true }>(`/api/phone-calls/missed/${encodeURIComponent(phone)}/dismiss`, { method: "POST" });
}

/** How fast missed calls got called back (owner). `days` 1–90. */
export function getCallbackReport(days: number) {
  return apiFetch<CallbackReport>(`/api/phone-calls/callback-report?days=${Math.min(90, Math.max(1, Math.round(days)))}`);
}

/** Taking calls: my on/off, who on the team has the line, and the server's watch on it. */
export const callPresenceKey = ["phone-call-presence"] as const;

export function getCallPresence() {
  return apiFetch<PhoneCallPresenceView>("/api/phone-calls/presence");
}

export function setCallAvailability(available: boolean) {
  return apiFetch<{ ok: true }>("/api/phone-calls/presence", { method: "PUT", body: { available } });
}

/** Every minute while this browser has the line (`onScreen`: the admin is looking at it, so calls ring in the page). */
export function sendCallHeartbeat(input: PhoneCallHeartbeatInput) {
  return apiFetch<{ ok: true }>("/api/phone-calls/presence/heartbeat", { method: "POST", body: input, keepalive: true });
}

export function getCallPushKey() {
  return apiFetch<{ pushKey: string }>("/api/phone-calls/push-key");
}

export function saveCallPushSubscription(input: CallPushSubscriptionInput) {
  return apiFetch<{ pushKey: string }>("/api/phone-calls/push-subscriptions", { method: "POST", body: input });
}

export function removeCallPushSubscription(endpoint: string) {
  return apiFetch<{ ok: true }>("/api/phone-calls/push-subscriptions/remove", { method: "POST", body: { endpoint } });
}

export function testCallPush() {
  return apiFetch<{ devices: number }>("/api/phone-calls/push-subscriptions/test", { method: "POST" });
}

/** Staff declined this ring: the server's own seat on the line lets it go too (else the caller keeps hearing it ring). */
export function releaseRing(callId: string) {
  return apiFetch<{ released: boolean }>("/api/phone-calls/rings/release", { method: "POST", body: { callId } });
}
