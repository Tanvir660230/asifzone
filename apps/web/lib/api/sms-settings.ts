import type { SmsNotificationSettings, UpdateSmsSettingsInput } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";
import type { ConfigRevision } from "./settings";

export function getSmsSettings() {
  return apiFetch<{ settings: SmsNotificationSettings }>("/api/sms-settings");
}

export function updateSmsSettings(input: UpdateSmsSettingsInput) {
  return apiFetch<{ settings: SmsNotificationSettings }>("/api/sms-settings", { method: "PATCH", body: input });
}

/** SMS › Recent changes (ERP OS W2). */
export function listSmsSettingsHistory(before?: string | null) {
  const qs = new URLSearchParams({ limit: "20" });
  if (before) qs.set("before", before);
  return apiFetch<{ items: ConfigRevision[]; nextCursor: string | null }>(`/api/sms-settings/history?${qs}`);
}

export function restoreSmsSettingsRevision(id: string) {
  return apiFetch<{ settings: SmsNotificationSettings }>(`/api/sms-settings/history/${id}/restore`, { method: "POST" });
}
