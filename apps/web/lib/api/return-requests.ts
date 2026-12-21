import type { CreateReturnRequestInput, GuestExchangeOptions, GuestExchangeRequestInput, PaginatedResult, ReturnRequest, ReturnRequestStatus } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";

export function createReturnRequest(input: CreateReturnRequestInput) {
  return apiFetch<{ request: ReturnRequest }>("/api/return-requests", { method: "POST", body: input });
}

export function listMyReturnRequests(params: { page?: number; pageSize?: number; status?: ReturnRequestStatus } = {}) {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("pageSize", String(params.pageSize));
  if (params.status) query.set("status", params.status);
  return apiFetch<PaginatedResult<ReturnRequest>>(`/api/return-requests/mine?${query.toString()}`);
}

/** Exchange without an account — the order number and the phone on the order prove it is theirs (as on Track your order). */
export function getGuestExchangeOptions(orderNumber: string, phone: string) {
  return apiFetch<GuestExchangeOptions>("/api/return-requests/guest/options", { method: "POST", body: { orderNumber, phone } });
}

export function createGuestExchangeRequest(input: GuestExchangeRequestInput) {
  return apiFetch<{ request: ReturnRequest }>("/api/return-requests/guest", { method: "POST", body: input });
}
