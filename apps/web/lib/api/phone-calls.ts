import type { AdminPhoneLineInput, CallerCard, CustomerTimeline, MissedCallEntry, FinishPhoneCallInput, PhoneCallEntry, PhoneCallStats, PhoneCallsLive, StartPhoneCallInput } from "@clothing-brand/shared";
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

export function getCustomerTimeline(phone: string, limit = 20) {
  return apiFetch<CustomerTimeline>(`/api/phone-calls/timeline?phone=${encodeURIComponent(phone)}&limit=${limit}`);
}

export function getMissedCalls() {
  return apiFetch<{ items: MissedCallEntry[] }>("/api/phone-calls/missed");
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

export function getCallsLive() {
  return apiFetch<PhoneCallsLive>("/api/phone-calls/live");
}
