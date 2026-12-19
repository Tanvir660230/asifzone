import { apiFetch } from "@/lib/api-client";

export interface AdminPageUsage {
  nodeId: string;
  opens: number;
  people: number;
  lastAt: string | null;
}

export interface AdminUsage {
  days: number;
  since: string;
  /** The first day anything was counted; null until the first page is opened after the counter went live. */
  countingSince: string | null;
  pages: AdminPageUsage[];
}

/** Count one open of an admin page (a navigation node). Fire-and-forget: a failed count never bothers the user. */
export const recordAdminPageView = (nodeId: string) =>
  apiFetch<void>("/api/admin-usage/views", { method: "POST", body: { nodeId } }).catch(() => undefined);

export const getAdminUsage = (days = 30) => apiFetch<AdminUsage>(`/api/admin-usage?days=${days}`);
