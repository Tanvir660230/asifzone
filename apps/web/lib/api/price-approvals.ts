import type { ApprovalPolicyInput, PriceCutPolicy } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";
import type { ConfigRevision } from "./settings";

/** ERP OS W4: a staff price cut over the owner's limit, waiting for approval. */
export interface PriceApproval {
  id: string;
  orderId: string;
  orderNumber: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  requestedAdjustment: number;
  previousAdjustment: number;
  subtotal: number;
  totalBefore: number;
  totalAfter: number;
  cutPercent: number | null;
  note: string | null;
  requestedBy: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  customerName?: string | null;
  orderStatus?: string | null;
}

export const priceApprovalKeys = {
  all: ["price-approvals"] as const,
  list: (status: "pending" | "decided") => ["price-approvals", "list", status] as const,
  order: (orderId: string) => ["price-approvals", "order", orderId] as const,
  policy: ["price-approvals", "policy"] as const,
};

export const listPriceApprovals = (status: "pending" | "decided") =>
  apiFetch<{ items: PriceApproval[]; pending: number }>(`/api/orders/price-approvals?status=${status}`);
export const decidePriceApproval = (id: string, decision: "approve" | "reject", note: string | null) =>
  apiFetch<{ approval: PriceApproval }>(`/api/orders/price-approvals/${id}/${decision}`, { method: "POST", body: { note } });
export const orderPriceApproval = (orderId: string) => apiFetch<{ approval: PriceApproval | null }>(`/api/orders/${orderId}/price-approval`);

export const getApprovalPolicy = () => apiFetch<{ policy: PriceCutPolicy }>("/api/settings/approval-policy");
export const updateApprovalPolicy = (input: ApprovalPolicyInput) => apiFetch<{ policy: PriceCutPolicy }>("/api/settings/approval-policy", { method: "PUT", body: input });
export function listApprovalPolicyHistory(before?: string | null) {
  const qs = new URLSearchParams({ limit: "20" });
  if (before) qs.set("before", before);
  return apiFetch<{ items: ConfigRevision[]; nextCursor: string | null }>(`/api/settings/approval-policy/history?${qs}`);
}
export const restoreApprovalPolicyRevision = (id: string) => apiFetch<{ policy: PriceCutPolicy }>(`/api/settings/approval-policy/history/${id}/restore`, { method: "POST" });
