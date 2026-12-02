import type { CountCatalogResult, CountLineUpdateInput, CountSessionAddLinesInput, CountSessionAddLinesResult, CountOpsInput, CountSessionSummary, CountSessionView, CreateCountSessionInput, CycleSuggestion } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";

/** Stock count sessions (apps/api domain/stock/count-session.service.ts). */
const BASE = "/api/v1/finance/stock/count-sessions";

export const countKeys = {
  list: ["stock-count-sessions"] as const,
  one: (id: string) => ["stock-count-session", id] as const,
  catalog: (id: string, q: string) => ["stock-count-session", id, "catalog", q] as const,
  suggestions: ["stock-count-suggestions"] as const,
};

export const listCountSessions = () => apiFetch<{ drafts: CountSessionSummary[]; recent: CountSessionSummary[] }>(BASE);
export const getCountSession = (id: string) => apiFetch<CountSessionView>(`${BASE}/${id}`);
export const countSuggestions = () => apiFetch<{ items: CycleSuggestion[] }>(`${BASE}/suggestions`);
export const createCountSession = (input: CreateCountSessionInput) => apiFetch<{ id: string }>(BASE, { method: "POST", body: input });
export const sendCountOps = (id: string, input: CountOpsInput) => apiFetch<{ applied: number; skipped: number; lines: Array<{ variantId: string; good: number; damaged: number; counted: boolean; version: number }> }>(`${BASE}/${id}/ops`, { method: "POST", body: input });
export const updateCountLine = (id: string, variantId: string, input: CountLineUpdateInput) => apiFetch<{ ok: true }>(`${BASE}/${id}/lines/${variantId}`, { method: "PATCH", body: input });
export const removeCountLine = (id: string, variantId: string) => apiFetch<{ ok: true }>(`${BASE}/${id}/lines/${variantId}`, { method: "DELETE" });
export const addCountLines = (id: string, input: CountSessionAddLinesInput) => apiFetch<{ ok: true } & CountSessionAddLinesResult>(`${BASE}/${id}/lines`, { method: "POST", body: input });
/** The whole shop, searched while counting ("Add to this count"). */
export const searchCountCatalog = (id: string, q: string, { signal }: { signal?: AbortSignal } = {}) => apiFetch<CountCatalogResult>(`${BASE}/${id}/catalog?q=${encodeURIComponent(q)}`, { signal });
export const addUnknownItem = (id: string, note: string) => apiFetch<{ ok: true }>(`${BASE}/${id}/unknown-items`, { method: "POST", body: { note } });
export const renameCountSession = (id: string, name: string) => apiFetch<{ ok: true }>(`${BASE}/${id}`, { method: "PATCH", body: { name } });
export const cancelCountSession = (id: string) => apiFetch<{ ok: true }>(`${BASE}/${id}/cancel`, { method: "POST" });
export const finalizeCountSession = (id: string) => apiFetch<{ lines: NonNullable<CountSessionView["result"]> }>(`${BASE}/${id}/finalize`, { method: "POST" });
export const correctCountSession = (id: string) => apiFetch<{ id: string }>(`${BASE}/${id}/correct`, { method: "POST" });
