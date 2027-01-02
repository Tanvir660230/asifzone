import type { OwnFieldList, OwnFieldPlace, OwnFieldShown, UpdateOwnFieldsInput } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";
import type { ConfigRevision } from "./settings";

/** Settings › Your fields: the store's own fields on orders, customers, suppliers and employees (api modules/own-fields). */
export function getOwnFields() {
  return apiFetch<OwnFieldList>("/api/own-fields");
}

export function saveOwnFields(input: UpdateOwnFieldsInput) {
  return apiFetch<OwnFieldList>("/api/own-fields", { method: "PUT", body: input });
}

/** What one supplier or employee holds. An order and a customer bring theirs along. */
export function getOwnFieldValues(place: OwnFieldPlace, recordId: string) {
  return apiFetch<{ ownFields: OwnFieldShown[] }>(`/api/own-fields/${place}/${recordId}`);
}

/** Fields left out are not touched; "" empties one. */
export function saveOwnFieldValues(place: OwnFieldPlace, recordId: string, values: Record<string, string>) {
  return apiFetch<{ ownFields: OwnFieldShown[] }>(`/api/own-fields/${place}/${recordId}`, { method: "PUT", body: { values } });
}

export function listOwnFieldHistory(before: string | null) {
  const qs = new URLSearchParams({ limit: "10", ...(before ? { before } : {}) });
  return apiFetch<{ items: ConfigRevision[]; nextCursor: string | null }>(`/api/own-fields/history?${qs}`);
}

export function restoreOwnFieldRevision(id: string) {
  return apiFetch<OwnFieldList>(`/api/own-fields/history/${id}/restore`, { method: "POST" });
}
