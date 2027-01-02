import type { ApplyOwnTagsInput, OwnTagList, TaggedKind, UpdateOwnTagsInput } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";
import type { ConfigRevision } from "./settings";

/** Settings › Tags: the store's own tags for orders and customers (api modules/own-tags). */
export function getOwnTags() {
  return apiFetch<OwnTagList>("/api/own-tags");
}

export function saveOwnTags(input: UpdateOwnTagsInput) {
  return apiFetch<OwnTagList>("/api/own-tags", { method: "PUT", body: input });
}

export function setOwnTags(kind: TaggedKind, input: Partial<ApplyOwnTagsInput> & { ids: string[] }) {
  return apiFetch<{ changed: number }>(`/api/own-tags/${kind}`, { method: "POST", body: input });
}

export function listOwnTagHistory(before: string | null) {
  const qs = new URLSearchParams({ limit: "10", ...(before ? { before } : {}) });
  return apiFetch<{ items: ConfigRevision[]; nextCursor: string | null }>(`/api/own-tags/history?${qs}`);
}

export function restoreOwnTagRevision(id: string) {
  return apiFetch<OwnTagList>(`/api/own-tags/history/${id}/restore`, { method: "POST" });
}
