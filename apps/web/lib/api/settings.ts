import type {
  CreateShippingZoneInput,
  IntegrationsView,
  SettingsOverview,
  ShippingZoneRow,
  StoreSettings,
  UpdateSettingsInput,
  UpdateShippingZoneInput,
  WhatsAppConnectInput,
  WhatsAppConnectResult,
} from "@clothing-brand/shared";
import { apiFetch } from "../api-client";

export function getSettings() {
  return apiFetch<{ settings: StoreSettings }>("/api/settings");
}

export function updateSettings(input: UpdateSettingsInput) {
  return apiFetch<{ settings: StoreSettings }>("/api/settings", { method: "PATCH", body: input });
}

/** Delivery zones (DR-17): what checkout charges per area. */
export function listShippingZones() {
  return apiFetch<{ items: ShippingZoneRow[] }>("/api/settings/shipping-zones");
}

export function createShippingZone(input: CreateShippingZoneInput) {
  return apiFetch<ShippingZoneRow>("/api/settings/shipping-zones", { method: "POST", body: input });
}

export function updateShippingZone(id: string, input: UpdateShippingZoneInput) {
  return apiFetch<ShippingZoneRow>(`/api/settings/shipping-zones/${id}`, { method: "PATCH", body: input });
}

export function deleteShippingZone(id: string) {
  return apiFetch<void>(`/api/settings/shipping-zones/${id}`, { method: "DELETE" });
}

export function uploadLogo(file: File) {
  const formData = new FormData();
  formData.append("image", file);
  return apiFetch<{ url: string }>("/api/settings/upload-logo", {
    method: "POST",
    body: formData,
    isFormData: true,
  });
}

/** The default social-sharing image (1200×630, see the API's processSocialImage). */
export function uploadSocialImage(file: File) {
  const form = new FormData();
  form.append("image", file);
  return apiFetch<{ url: string }>("/api/settings/upload-social-image", {
    method: "POST",
    body: form,
  });
}

export function uploadFavicon(file: File) {
  const formData = new FormData();
  formData.append("image", file);
  return apiFetch<{ url: string }>("/api/settings/upload-favicon", {
    method: "POST",
    body: formData,
    isFormData: true,
  });
}

export function uploadPaymentMethodsImage(file: File) {
  const formData = new FormData();
  formData.append("image", file);
  return apiFetch<{ url: string }>("/api/settings/upload-payment-methods-image", {
    method: "POST",
    body: formData,
    isFormData: true,
  });
}

/** Phase 12 (D-4): booleans-only integration status (GET /api/v1/ops/providers, settings.manage). */
export interface ProviderStatusEntry {
  capability: "payments" | "sms" | "email" | "push" | "courier" | "serverEvents";
  provider: string;
  enabled: boolean;
  credentialsPresent: boolean;
  /** Selected AND credentials present — whether the admin offers this capability's actions. */
  available: boolean;
  /** Names of credential variables still unset (never values). */
  missingCredentials: string[];
}

export function getProviderStatus() {
  return apiFetch<{ providers: ProviderStatusEntry[] }>("/api/v1/ops/providers");
}

/** Phase 12 D-4: booleans only — which provider-backed actions work on this deployment. Read from the answer every admin may have, whatever their role. */
export interface ProviderCapabilities {
  sms: boolean;
  email: boolean;
  push: boolean;
  courier: boolean;
  payments: { SSLCOMMERZ: boolean; EPS_PG: boolean };
}

export function getProviderCapabilities() {
  return apiFetch<{ capabilities: ProviderCapabilities }>("/api/v1/admin/store-capabilities");
}

/** Settings › Integrations — third-party credentials (OWNER). Secrets come back only as a source + last-4 hint. */
export function getIntegrations() {
  return apiFetch<IntegrationsView>("/api/settings/integrations");
}

/** `null` removes the dashboard value (the server's environment value, if any, applies again). */
export type PurchaseTiming = "confirmed" | "placed";

/** Settings › Ads & tracking (apps/api/src/modules/settings/ad-signals.service.ts). */
export interface AdSignalsView {
  timing: PurchaseTiming;
  sending: { meta: boolean; tiktok: boolean };
  week: { days: number; placed: number; confirmed: number; cancelled: number; waiting: number; typicalWaitMinutes: number | null; slowWaitMinutes: number | null };
}

export function getAdSignals() {
  return apiFetch<AdSignalsView>("/api/settings/ad-signals");
}

export function updateIntegrations(values: Record<string, string | null>) {
  return apiFetch<IntegrationsView>("/api/settings/integrations", { method: "PATCH", body: { values } });
}

/** Connect WhatsApp: relays Meta's Embedded Signup result; the API finishes the connection server-side. */
export function connectWhatsApp(input: WhatsAppConnectInput) {
  return apiFetch<WhatsAppConnectResult>("/api/settings/integrations/whatsapp/connect", { method: "POST", body: input });
}

/** Import past chats: queues a copy of the last `days` of Messenger / Instagram conversations into the Inbox. */
export function importPastChats(days: number) {
  return apiFetch<{ queued: true }>("/api/settings/integrations/meta/import-history", { method: "POST", body: { days } });
}

export function generateWebPushKeys() {
  return apiFetch<IntegrationsView>("/api/settings/integrations/webpush/generate-keys", { method: "POST" });
}

/** Service keys (Settings › Integrations › Chat app): a trusted program, e.g. the Tahafi chat app, sends confirmed orders. */
export interface ServiceKeyRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  admin: { name: string } | null;
}

export function listServiceKeys() {
  return apiFetch<{ serviceKeys: ServiceKeyRow[] }>("/api/settings/service-keys");
}

/** The full key is in this response only; it is never shown again. */
export function createServiceKey(name: string) {
  return apiFetch<{ key: string; serviceKey: Pick<ServiceKeyRow, "id" | "name" | "prefix" | "createdAt"> }>("/api/settings/service-keys", { method: "POST", body: { name } });
}

export function revokeServiceKey(id: string) {
  return apiFetch<{ serviceKey: { id: string; revokedAt: string | null } }>(`/api/settings/service-keys/${id}/revoke`, { method: "POST" });
}

/** Settings › Change history (docs/modules/configuration): one saved change, only the fields it changed. */
export interface SettingsRevision {
  id: string;
  changes: Array<{ field: string; before: unknown; after: unknown }>;
  adminId: string | null;
  adminName: string | null;
  /** Set when this change put back an earlier one. */
  restoredFromId: string | null;
  createdAt: string;
}

export function listSettingsHistory(before?: string | null) {
  const qs = new URLSearchParams({ limit: "20" });
  if (before) qs.set("before", before);
  return apiFetch<{ items: SettingsRevision[]; nextCursor: string | null; notRestorable: string[] }>(`/api/settings/history?${qs}`);
}

/** Settings › All rules (docs/ALL_RULES.md). */
export function getSettingsOverview() {
  return apiFetch<SettingsOverview>("/api/settings/overview");
}

export function restoreSettingsRevision(id: string) {
  return apiFetch<{ settings: StoreSettings; skipped: string[] }>(`/api/settings/history/${id}/restore`, { method: "POST" });
}

/** A change in any history (ERP OS W2): entityId is the row (zone, rule) or "singleton" for one settings page. */
export type ConfigRevision = SettingsRevision & { entityId: string };

export function listZoneHistory(before?: string | null) {
  const qs = new URLSearchParams({ limit: "20" });
  if (before) qs.set("before", before);
  return apiFetch<{ items: ConfigRevision[]; nextCursor: string | null }>(`/api/settings/shipping-zones/history?${qs}`);
}

export function restoreZoneRevision(id: string) {
  return apiFetch<{ zone: ShippingZoneRow }>(`/api/settings/shipping-zones/history/${id}/restore`, { method: "POST" });
}
