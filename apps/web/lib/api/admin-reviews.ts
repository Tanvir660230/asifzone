import type { PaginatedResult, ProductReview, ReviewStatus } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";

export function listReviewsAdmin(params: { page?: number; pageSize?: number; status?: ReviewStatus; ratingMin?: number; ratingMax?: number } = {}) {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("pageSize", String(params.pageSize));
  if (params.status) query.set("status", params.status);
  if (params.ratingMin) query.set("ratingMin", String(params.ratingMin));
  if (params.ratingMax) query.set("ratingMax", String(params.ratingMax));
  return apiFetch<PaginatedResult<ProductReview>>(`/api/reviews/admin?${query.toString()}`);
}

export function moderateReview(id: string, status: "APPROVED" | "REJECTED") {
  return apiFetch<{ review: ProductReview }>(`/api/reviews/admin/${id}`, { method: "PATCH", body: { status } });
}

/** Whether the review may be quoted on its own (landing-page highlight, homepage cards). It stays listed either way. */
export function setReviewFeature(id: string, canFeature: boolean) {
  return apiFetch<{ review: ProductReview }>(`/api/reviews/admin/${id}/feature`, { method: "PATCH", body: { canFeature } });
}

export function bulkModerateReviews(ids: string[], status: "APPROVED" | "REJECTED") {
  return apiFetch<{ updated: number }>(`/api/reviews/admin/bulk`, { method: "POST", body: { ids, status } });
}

export function deleteReview(id: string) {
  return apiFetch<void>(`/api/reviews/admin/${id}`, { method: "DELETE" });
}
