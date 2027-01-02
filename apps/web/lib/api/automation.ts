import { apiFetch } from "../api-client";
import type { RuleTriggerName } from "@clothing-brand/shared";
import type { ConfigRevision } from "./settings";

/** Rules (ERP redesign 2026-12-17): the owner's "when / if / then" (api modules/automation). Which conditions and steps
 * fit which start is in packages/shared/src/rule-kinds.ts. */
export type RuleTrigger = RuleTriggerName;
/** The other triggers name no status. */
export const triggerNamesStatus = (t: RuleTrigger) => t === "STATUS" || t === "WAITING";
export type RuleStatus = "PENDING" | "CONFIRMED" | "PROCESSING" | "PACKED" | "SHIPPED" | "DELIVERED" | "PARTIALLY_DELIVERED" | "CANCELLED" | "RETURNED";
/** Statuses a status-change rule can wait for. */
export const CHANGE_STATUSES: RuleStatus[] = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "PARTIALLY_DELIVERED", "CANCELLED", "RETURNED"];
/** Statuses a waiting rule (ERP OS W7) can watch: ones an order should move on from. */
export const WAIT_STATUSES: RuleStatus[] = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"];
export const MAX_WAIT_HOURS = 336;

export interface RuleConditions {
  minTotal?: number;
  maxTotal?: number;
  payment?: Array<"COD" | "PREPAID">;
  via?: Array<"website" | "chat" | "told">;
  fromAd?: true;
  dhaka?: "inside" | "outside";
  customer?: "new" | "repeat";
  risk?: "medium" | "high";
  minPieces?: number;
  tagId?: string;
  /** Stock rules. */
  soldOut?: true;
  categoryId?: string;
  minSold?: number;
}

export type RuleAction =
  | { type: "task"; title: string; assigneeId?: string | null; role?: "OWNER" | "MANAGER" | "STAFF" | null; due: "today" | "tomorrow" }
  | { type: "assign_calls"; adminId: string }
  | { type: "hold"; hours: number; note?: string }
  | { type: "note"; text: string }
  | { type: "tag"; on: "order" | "customer"; tagId: string }
  | { type: "sms"; text: string }
  | { type: "alert"; title: string };

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: RuleTrigger;
  statusTo: RuleStatus | null;
  /** Waiting rules: hours in `statusTo` before the rule acts. */
  afterHours: number | null;
  conditions: RuleConditions;
  actions: RuleAction[];
  summary: string;
  runCount: number;
  createdBy: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export interface RuleInput {
  name: string;
  enabled?: boolean;
  trigger: RuleTrigger;
  statusTo?: RuleStatus | null;
  afterHours?: number | null;
  conditions: RuleConditions;
  actions: RuleAction[];
}

export interface RulePreview {
  looked: number;
  matched: number;
  examples: Array<{ id: string; orderNumber: string; total: number }>;
  summary: string;
}

export interface RuleRun {
  id: string;
  ruleId: string;
  orderId: string | null;
  orderNumber: string | null;
  /** What a run that isn't about an order was about. */
  subjectType: "ORDER" | "PRODUCT" | "LEAD";
  subjectId: string | null;
  subjectLabel: string | null;
  outcome: "DONE" | "PARTLY" | "FAILED";
  detail: string[];
  createdAt: string;
  rule: { name: string };
}

export const listRules = () => apiFetch<{ rules: Rule[] }>("/api/automation/rules");
export const createRule = (input: RuleInput) => apiFetch<{ rule: Rule }>("/api/automation/rules", { method: "POST", body: input });
export const updateRule = (id: string, patch: Partial<RuleInput>) => apiFetch<{ rule: Rule }>(`/api/automation/rules/${id}`, { method: "PATCH", body: patch });
export const deleteRule = (id: string) => apiFetch<void>(`/api/automation/rules/${id}`, { method: "DELETE" });
export const previewRule = (input: { trigger: RuleTrigger; statusTo?: RuleStatus | null; afterHours?: number | null; conditions: RuleConditions }) =>
  apiFetch<RulePreview>("/api/automation/rules/preview", { method: "POST", body: input });

export function listRuleRuns(opts: { ruleId?: string; orderId?: string; take?: number } = {}) {
  const q = new URLSearchParams();
  if (opts.ruleId) q.set("ruleId", opts.ruleId);
  if (opts.orderId) q.set("orderId", opts.orderId);
  if (opts.take) q.set("take", String(opts.take));
  const qs = q.toString();
  return apiFetch<{ runs: RuleRun[] }>(`/api/automation/runs${qs ? `?${qs}` : ""}`);
}

/** Rule history (ERP OS W2): every rule added, changed or removed (entityId = rule id). */
export function listRuleHistory(before?: string | null) {
  const qs = new URLSearchParams({ limit: "20" });
  if (before) qs.set("before", before);
  return apiFetch<{ items: ConfigRevision[]; nextCursor: string | null }>(`/api/automation/rules/history?${qs}`);
}

export function restoreRuleRevision(id: string) {
  return apiFetch<{ rule: Rule }>(`/api/automation/rules/history/${id}/restore`, { method: "POST" });
}
