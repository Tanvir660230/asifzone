import type { ReasonListKey, ReasonLists, UpdateReasonListInput } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";
import type { ConfigRevision } from "./settings";

/** Settings › Reasons: the reasons staff pick from (api modules/reason-lists). */
export function getReasonLists() {
  return apiFetch<{ lists: ReasonLists }>("/api/reason-lists");
}

export function saveReasonList(list: ReasonListKey, input: UpdateReasonListInput) {
  return apiFetch<{ lists: ReasonLists }>(`/api/reason-lists/${list}`, { method: "PUT", body: input });
}

export function listReasonHistory(before: string | null) {
  const qs = new URLSearchParams({ limit: "10", ...(before ? { before } : {}) });
  return apiFetch<{ items: ConfigRevision[]; nextCursor: string | null }>(`/api/reason-lists/history?${qs}`);
}

export function restoreReasonRevision(id: string) {
  return apiFetch<{ lists: ReasonLists }>(`/api/reason-lists/history/${id}/restore`, { method: "POST" });
}
