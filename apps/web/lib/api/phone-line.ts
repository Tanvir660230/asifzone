import type { PhoneLine } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";

/** The store's IP Call BD line for the browser softphone (Settings › Integrations). Fetched when a call starts, not cached. */
export function getPhoneLine() {
  return apiFetch<PhoneLine>("/api/settings/phone-line");
}
