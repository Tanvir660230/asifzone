import type { FraudCategory, OtherCourierRecord, ScheduledOrder } from "@clothing-brand/shared";
import type {
  Order,
  OrderPaymentSummary,
  AdminOrderListItem,
  OrderStatus,
  BulkOrderStatusResult,
  PaymentStatus,
  PaymentMethod,
  PaginatedResult,
  UpdateOrderDetailsInput,
  AdminCreateOrderInput,
  AdjustOrderPriceInput,
  DoorShortfallInput,
  ReconcilePartialDeliveryInput,
  ReceiveReturnedParcelInput,
  OrderQueueId,
  OrderExceptionId,
  OrderExceptionsBoard,
  ConfirmationDecisionInput,
  ConfirmationOutcome,
  OrderConfirmationState,
  MyCallingDay,
  PackCheckResponse,
  PackItemLine,
  PackScanResponse,
  PackSwapInput,
} from "@clothing-brand/shared";
import { apiDownload, apiFetch, type FetchSignal } from "../api-client";

export type OrderOpsEvent = "confirmed" | "booked" | "delivered" | "partially_delivered" | "returned" | "cancelled";

export interface AdminOrderListParams {
  page?: number;
  pageSize?: number;
  status?: OrderStatus;
  statusIn?: OrderStatus[];
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  search?: string;
  deleted?: boolean;
  courierBooked?: "true" | "false";
  ownTag?: string;
  /** "fld_x" (filled in) or "fld_x~value" (packages/shared own-fields.ts). */
  ownField?: string;
  courierStatus?: string;
  shippingDivision?: string;
  shippingDistrict?: string;
  // "true" = only PENDING orders whose confirmation-call follow-up is due now or overdue.
  followUpDue?: "true";
  // "true" = COD orders still PENDING after 48 h (owner decision Q6) — a person decides; nothing is released automatically.
  codPendingStale?: "true";
  // "true" = the "Needs action" queue (every order a person has to act on).
  needsAction?: "true";
  // "true" = only CANCELLED orders where paymentStatus is still PAID — the refund-risk queue.
  cancelledButPaid?: "true";
  // "true" = only RETURNED orders still holding money — the "returned, refund may be owed" queue.
  refundDue?: "true";
  // "true" = only booked orders on courier hold or with a failed status sync.
  courierIssue?: "true";
  /** Customer confirmation queues (Order Operations phase 3). */
  confirmQueue?: "callNow" | "callLater" | "escalated";
  /** Order hold (docs/ORDER_HOLD.md): "on" = held orders only, "off" = none on hold. */
  hold?: "on" | "off";
  /** Parcel-operations queues (phase 4). */
  parcelQueue?: "handoverPending" | "comingBack" | "inspectionPending" | "scanDiscrepancy" | "stuckInTransit" | "returnOverdue" | "deliveredUnpaid";
  /** "active": the daily work list — finished orders left out. "history": only finished orders (Order history). */
  scope?: "active" | "history";
  dateFrom?: string;
  dateTo?: string;
  /** Daily-pulse drill-down: orders that reached this step on `opsDate` (both needed). */
  opsEvent?: OrderOpsEvent;
  opsDate?: string;
  /** Exception Center drill-down (GET /api/orders/exceptions counts the same set). */
  exception?: OrderExceptionId;
  sortBy?: "orderNumber" | "customerName" | "paymentStatus" | "total" | "status" | "createdAt" | "statusChangedAt";
  sortDir?: "asc" | "desc";
}

export interface OrderStats {
  todayOrders: number;
  todayRevenue: number;
  pending: number;
  needsAttention: number;
  followUpDue: number;
  cancelledButPaidCount: number;
  /** Orders on the daily work list, per status (finished orders are in historyStatusCounts). */
  statusCounts: Record<OrderStatus, number>;
  /** Finished orders — Order history — per status. */
  historyStatusCounts: Record<OrderStatus, number>;
  /** One count per quick filter, computed by the same where-builder the list uses (ORDER_QUEUE_FILTERS). */
  queueCounts: Record<OrderQueueId, number>;
  /** Return/exchange requests waiting for a decision. */
  returnRequestsPending: number;
}

/** Per-order outcome of a bulk trash / restore / permanent delete — the server runs each order on its own. */
export interface BulkOrderOutcome {
  succeeded: string[];
  failed: Array<{ id: string; orderNumber: string | null; reason: string }>;
}

function buildOrderListQuery(params: AdminOrderListParams) {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("pageSize", String(params.pageSize));
  if (params.status) query.set("status", params.status);
  if (params.statusIn?.length) query.set("statusIn", params.statusIn.join(","));
  if (params.paymentStatus) query.set("paymentStatus", params.paymentStatus);
  if (params.paymentMethod) query.set("paymentMethod", params.paymentMethod);
  if (params.search) query.set("search", params.search);
  if (params.deleted) query.set("deleted", "true");
  if (params.courierBooked) query.set("courierBooked", params.courierBooked);
  if (params.courierStatus) query.set("courierStatus", params.courierStatus);
  if (params.shippingDivision) query.set("shippingDivision", params.shippingDivision);
  if (params.shippingDistrict) query.set("shippingDistrict", params.shippingDistrict);
  if (params.ownTag) query.set("ownTag", params.ownTag);
  if (params.ownField) query.set("ownField", params.ownField);
  if (params.followUpDue) query.set("followUpDue", params.followUpDue);
  if (params.codPendingStale) query.set("codPendingStale", params.codPendingStale);
  if (params.needsAction) query.set("needsAction", params.needsAction);
  if (params.cancelledButPaid) query.set("cancelledButPaid", params.cancelledButPaid);
  if (params.refundDue) query.set("refundDue", params.refundDue);
  if (params.courierIssue) query.set("courierIssue", params.courierIssue);
  if (params.confirmQueue) query.set("confirmQueue", params.confirmQueue);
  if (params.hold) query.set("hold", params.hold);
  if (params.parcelQueue) query.set("parcelQueue", params.parcelQueue);
  if (params.scope) query.set("scope", params.scope);
  if (params.dateFrom) query.set("dateFrom", params.dateFrom);
  if (params.dateTo) query.set("dateTo", params.dateTo);
  if (params.opsEvent && params.opsDate) {
    query.set("opsEvent", params.opsEvent);
    query.set("opsDate", params.opsDate);
  }
  if (params.exception) query.set("exception", params.exception);
  if (params.sortBy) query.set("sortBy", params.sortBy);
  if (params.sortDir) query.set("sortDir", params.sortDir);
  return query;
}

export function listOrders(params: AdminOrderListParams = {}, { signal }: FetchSignal = {}) {
  return apiFetch<PaginatedResult<AdminOrderListItem>>(`/api/orders?${buildOrderListQuery(params).toString()}`, { signal });
}

export function getOrderStats() {
  return apiFetch<OrderStats>("/api/orders/stats");
}

/** CSV export needs the browser's cookie jar for admin auth but isn't JSON, so it bypasses apiFetch —
 * a plain same-tab navigation lets the browser handle the file download via Content-Disposition. */
/** Saves the current filtered list as CSV; rejects with the server's message (bad filter, expired session) on failure. */
export function downloadOrdersCsv(params: AdminOrderListParams = {}) {
  return apiDownload(`/api/orders/export/csv?${buildOrderListQuery(params).toString()}`, "orders.csv");
}

export function bulkGetOrders(ids: string[]) {
  // Each order carries its payment ledger position — labels print `payment.codToCollect` as the COD amount.
  return apiFetch<{ orders: Array<Order & { payment: OrderPaymentSummary }> }>("/api/orders/bulk/get", { method: "POST", body: { ids } });
}

/** sessionStorage key the Orders list page writes selected ids to and the print-labels page reads
 * from — shared here so the two never drift apart on the key name. */
export const PRINT_LABEL_ORDER_IDS_KEY = "print-label-order-ids";

export function getOrder(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}`);
}

/** Admin "Create order" page — phone/Facebook orders a staff member types in themselves. Goes
 * through the same server-side createOrder pipeline as storefront checkout (stock decrement,
 * pricing, snapshotting), just via an admin-only endpoint that skips the online-gateway path. */
export function createManualOrder(input: AdminCreateOrderInput, idempotencyKey?: string) {
  return apiFetch<{ order: Order }>("/api/orders/admin", { method: "POST", body: input, idempotencyKey });
}

export function updateOrderStatus(id: string, status: OrderStatus, note?: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/status`, { method: "PATCH", body: { status, note } });
}

export function updateOrderDetails(id: string, input: UpdateOrderDetailsInput) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/details`, { method: "PATCH", body: input });
}

/** "Hold — call back later": records a confirmation-call attempt that was neither a clear yes nor
 * no, without changing the order's status. `followUpAt` is an ISO datetime string. */
export function holdOrder(id: string, followUpAt: string, note?: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/hold`, {
    method: "POST",
    body: { followUpAt, note: note || undefined },
  });
}

/** Order hold (docs/ORDER_HOLD.md): the customer asked us to wait until `until` (ISO). The server decides whether the
 * stock stays reserved or goes back on sale (`order.holdStockReleased`). */
export function placeOrderHold(id: string, input: { reason: string; reasonId?: string; until?: string; deliverOn?: string; note?: string }) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/order-hold`, { method: "POST", body: input });
}

/** Ends the hold: the order returns to its queue and takes its stock back (409 when it sold out meanwhile). */
/** Orders › Scheduled: every order waiting for its send day, by send day (order-schedule.service). */
/** Scheduled › Change date: the same hold, a new day (POST /:id/order-hold/reschedule). */
export function rescheduleOrderHold(id: string, input: { deliverOn: string; reason?: string; reasonId?: string; note?: string }) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/order-hold/reschedule`, { method: "POST", body: input });
}

export function listScheduledOrders() {
  return apiFetch<{ today: string; orders: ScheduledOrder[] }>("/api/orders/scheduled");
}

export function endOrderHold(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/order-hold/end`, { method: "POST" });
}

export function clearOrderHold(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/hold/clear`, { method: "POST" });
}

/** Manual total nudge (negotiated discount/surcharge) applied during the confirmation call —
 * replaces whatever adjustment was already on the order, it isn't additive. */
export function adjustOrderPrice(id: string, input: AdjustOrderPriceInput) {
  // ERP OS W4: a cut over the owner's limit comes back 202 with pendingApproval; the order is unchanged.
  return apiFetch<{ order: Order; pendingApproval?: { id: string; requestedAdjustment: number } }>(`/api/orders/${id}/price`, { method: "PATCH", body: input });
}

/** A parcel cancelled after it shipped has physically come back: restocks every unit still out (or the given lines).
 * Refused when nothing is left to receive. */
export function receiveReturnedParcel(id: string, input: ReceiveReturnedParcelInput) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/receive-return`, { method: "POST", body: input });
}

/** Attar lines still on the shelf: their bottles filled (READY), some of them (PARTLY_FILLED) or none yet (AWAITING_FILL) —
 * filled bottles go to waiting orders oldest first. Empty when the order has no attar waiting. */
export interface OrderFillLine { orderItemId: string; units: number; filled: number; toFill: number; status: "READY" | "PARTLY_FILLED" | "AWAITING_FILL" }
export function getOrderFillStatus(id: string, { signal }: FetchSignal = {}) {
  return apiFetch<{ lines: OrderFillLine[] }>(`/api/orders/${id}/fill-status`, { signal });
}

/** Resolves a PARTIALLY_DELIVERED order — declares how many units of each line item actually came
 * back so they can be restocked. See OrderDetailPanel's "Partial delivery" card. */
export function reconcilePartialDelivery(id: string, input: ReconcilePartialDeliveryInput) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/reconcile-partial-delivery`, { method: "PATCH", body: input });
}

export interface DoorShortfall {
  orderId: string;
  orderNumber: string;
  customerName: string;
  deliveredAt: string;
  expected: number;
  collected: number;
  shortfall: number;
  recorded: boolean;
  paidOut: number | null;
  deliveryCharge: number;
  /** Only the delivery charge (or next to nothing) came in: the customer most likely refused. */
  looksRefused: boolean;
}

/** Delivered parcels whose courier collected less than the order says (docs/PAYMENT_LEDGER.md §5d). */
export function listDoorShortfalls(opts: { signal?: AbortSignal } = {}) {
  return apiFetch<{ items: DoorShortfall[] }>("/api/orders/door-shortfalls", opts);
}

export function decideDoorShortfall(id: string, input: DoorShortfallInput) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/door-shortfall`, { method: "POST", body: input });
}

export function deleteOrder(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}`, { method: "DELETE" });
}

export function restoreOrder(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/restore`, { method: "POST" });
}

export function permanentlyDeleteOrder(id: string) {
  return apiFetch<void>(`/api/orders/${id}/permanent`, { method: "DELETE" });
}

export function bulkUpdateOrderStatus(ids: string[], status: OrderStatus, note?: string) {
  return apiFetch<BulkOrderStatusResult>("/api/orders/bulk/status", { method: "POST", body: { ids, status, note: note || null } });
}

/** Pack scan: the scanned label's confirmed / processing order becomes Packed (pack-scan.service.ts). */
export function packByScan(code: string, items?: string[]) {
  return apiFetch<PackScanResponse>("/api/orders/pack-scan", { method: "POST", body: items ? { code, items } : { code } });
}

/** Two-scan pack: the label's order and what goes in it (changes nothing). */
export function checkPack(code: string) {
  return apiFetch<PackCheckResponse>("/api/orders/pack-scan/check", { method: "POST", body: { code } });
}

/** "Send this instead": swap one piece for the one in hand, at the same total. */
export function packSwap(orderId: string, input: PackSwapInput) {
  return apiFetch<{ ok: boolean; orderId: string; items: PackItemLine[] }>(`/api/orders/${orderId}/pack-swap`, { method: "POST", body: input });
}

export function bulkDeleteOrders(ids: string[]) {
  return apiFetch<BulkOrderOutcome>("/api/orders/bulk/delete", { method: "POST", body: { ids } });
}

export function bulkRestoreOrders(ids: string[]) {
  return apiFetch<BulkOrderOutcome>("/api/orders/bulk/restore", { method: "POST", body: { ids } });
}

export function bulkPermanentlyDeleteOrders(ids: string[]) {
  return apiFetch<BulkOrderOutcome>("/api/orders/bulk/permanent", { method: "POST", body: { ids } });
}

export function bookCourier(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/courier/book`, { method: "POST" });
}

export type AlternateCourierId = "pathao" | "redx";
export interface CourierPlace {
  id: number;
  name: string;
}
export interface AlternatePlaceOptions {
  courier: AlternateCourierId;
  configured: boolean;
  cities: CourierPlace[];
  zones: CourierPlace[];
  areas: CourierPlace[];
  suggested: { cityId?: number; zoneId?: number; areaId?: number };
}

/** Pathao / RedX: that courier's place lists for this order, the order's thana matched first. */
export function alternateCourierPlaces(id: string, courier: AlternateCourierId, pick: { cityId?: number; zoneId?: number } = {}) {
  const q = new URLSearchParams();
  if (pick.cityId) q.set("cityId", String(pick.cityId));
  if (pick.zoneId) q.set("zoneId", String(pick.zoneId));
  const qs = q.toString();
  return apiFetch<AlternatePlaceOptions>(`/api/orders/${id}/courier/${courier}/places${qs ? `?${qs}` : ""}`);
}

export function bookAlternateCourier(id: string, courier: AlternateCourierId, place: { cityId?: number; zoneId?: number; areaId?: number; areaName?: string }) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/courier/${courier}/book`, { method: "POST", body: place });
}

export function refreshCourierStatus(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/courier/refresh`, { method: "POST" });
}

/** Link a parcel Steadfast already holds (its answer to our booking was lost, or it was made in the Steadfast panel). */
export function linkCourier(id: string, body: { consignmentId: string; trackingCode: string; trackingLink?: string }) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/courier/link`, { method: "POST", body });
}

export function courierUpdateDone(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/courier-update-done`, { method: "POST" });
}

export function unlinkCourier(id: string) {
  return apiFetch<{ order: Order }>(`/api/orders/${id}/courier/unlink`, { method: "POST" });
}

export interface BulkCourierBookResult {
  booked: Array<{ orderId: string; orderNumber: string; trackingNumber: string }>;
  failed: Array<{ orderId: string; orderNumber: string; reason: string }>;
}

export function bulkBookCourier(ids: string[]) {
  return apiFetch<BulkCourierBookResult>("/api/orders/bulk/courier/book", { method: "POST", body: { ids } });
}

export interface BulkCourierSyncResult {
  synced: Array<{ orderId: string; orderNumber: string; courierStatus: string }>;
  failed: Array<{ orderId: string; orderNumber: string; reason: string }>;
}

export function bulkSyncCourier(ids: string[]) {
  return apiFetch<BulkCourierSyncResult>("/api/orders/bulk/courier/sync", { method: "POST", body: { ids } });
}

export interface CourierExternalResult {
  updated: string[];
  skipped: Array<{ orderId: string; orderNumber: string | null; reason: string }>;
}

/** Parcels booked on a courier account this store can't read: stop checking them (external) or start again. */
export function setCourierExternal(ids: string[], external: boolean) {
  return apiFetch<CourierExternalResult>("/api/orders/bulk/courier/external", { method: "POST", body: { ids, external } });
}

export interface BulkDeliveryScoreResult {
  checked: Array<{ orderId: string; orderNumber: string; successRate: number | null; totalParcels: number; volumeRange: string | null }>;
  failed: Array<{ orderId: string; orderNumber: string; reason: string }>;
}

export function bulkCheckDeliveryScore(ids: string[]) {
  return apiFetch<BulkDeliveryScoreResult>("/api/orders/bulk/delivery-score", { method: "POST", body: { ids } });
}

export function getSteadfastBalance() {
  return apiFetch<{ balance: number }>("/api/courier/steadfast/balance");
}

/** The parcel note for the courier: the one built from the store's courier-note rules, staff's own wording if set, what
 * will be sent (`effective`), and — once booked — what was sent. */
export interface OrderCourierNote {
  built: string | null;
  override: string | null;
  effective: string | null;
  sent: string | null;
  booked: boolean;
}

export function getOrderCourierNote(id: string) {
  return apiFetch<OrderCourierNote>(`/api/orders/${id}/courier-note`);
}

/** Customer confirmation calls (Order Operations phase 3). */
export function getConfirmation(id: string) {
  return apiFetch<OrderConfirmationState>(`/api/orders/${id}/confirmation`);
}

export function recordConfirmationAttempt(id: string, input: { outcome: ConfirmationOutcome; note?: string; callbackAt?: string; redial?: boolean }) {
  return apiFetch<OrderConfirmationState>(`/api/orders/${id}/confirmation-attempts`, { method: "POST", body: input });
}

export function decideConfirmation(id: string, input: ConfirmationDecisionInput) {
  return apiFetch<OrderConfirmationState>(`/api/orders/${id}/confirmation`, { method: "PATCH", body: input });
}

export function releaseConfirmation(id: string) {
  return apiFetch<OrderConfirmationState>(`/api/orders/${id}/confirmation/release`, { method: "POST" });
}

/** Claim the next order to call (null: nobody is waiting). `skip`: orders passed over in this calling run — never handed
 * back, and this operator's claim on them is let go. */
export function takeNextConfirmation(skip: string[] = []) {
  return apiFetch<{ next: { orderId: string; orderNumber: string } | null }>("/api/orders/confirmation/next", { method: "POST", body: { skip } });
}

/** This operator's confirmation calls today (calling mode's "your day"). */
export function getMyCallingDay() {
  return apiFetch<MyCallingDay>("/api/orders/confirmation/my-day");
}

/** The Exception Center's counts (Today's Operations); each opens the list with `?f.exception=<id>`. */
export function getOrderExceptions({ signal }: FetchSignal = {}) {
  return apiFetch<OrderExceptionsBoard>("/api/orders/exceptions", { signal });
}

/** One phone's Steadfast record as POST /api/orders/bulk/courier-score returns it (the API's PhoneCourierScore). */
export interface PhoneCourierScore {
  phone: string;
  status: "OK" | "ERROR";
  successRate: number | null;
  cancellationRate: number | null;
  returnRate: number | null;
  totalParcels: number;
  deliveredCount: number | null;
  cancelledCount: number | null;
  volumeRange: string | null;
  fraudReports: number;
  doubtfulReports: boolean;
  fraudCategories: FraudCategory[];
  /** Parcels with other couriers; empty = nothing known. Missing from an API older than 2026-12-21. */
  otherCouriers?: OtherCourierRecord[];
  checkedAt: string | null;
  /** A score already stored on the website: no Steadfast call was made. */
  cached: boolean;
  error: string | null;
}

/** A phone's courier record: one checked within `maxAgeDays` is returned as stored, else Steadfast is asked (orders.manage). */
export function courierScoreByPhone(phone: string, maxAgeDays = 7, { signal }: FetchSignal = {}) {
  return apiFetch<{ scores: PhoneCourierScore[] }>("/api/orders/bulk/courier-score", { method: "POST", body: { phones: [phone], maxAgeDays }, signal }).then(
    (r) => r.scores[0] ?? null,
  );
}
