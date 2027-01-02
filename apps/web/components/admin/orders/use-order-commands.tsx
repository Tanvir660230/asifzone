"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { COURIER_TRUST_LEVEL_LABEL, PRE_SHIPMENT_STATUSES, courierTrust, type DeliveryScore, type Order, type OrderStatus } from "@clothing-brand/shared";
import { getOrderRisk, type OrderRisk } from "@/lib/api/admin-analytics";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import * as parcelScansApi from "@/lib/api/parcel-scans";
import { PICK_LIST_ORDER_IDS_KEY } from "@/lib/api/warehouse";
import type { BulkOrderOutcome } from "@/lib/api/admin-orders";
import { ApiError } from "@/lib/api-client";
import { courierStatusLabel, formatPrice, orderStatusLabel } from "@/lib/format";
import { BulkResultDialog, type BulkResult } from "./bulk-result-dialog";
import { COURIER_PROVIDER_LABEL, invalidateOrderQueries, orderKeys } from "./order-domain";
import { StatusChangeDialog, type StatusChangeOrder, type StatusChangeRequest } from "./status-change-dialog";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";
import { courierReason } from "@/lib/admin/sentence-words";

type OrderRef = Pick<Order, "id" | "orderNumber">;
type TrashableOrder = OrderRef & Pick<Order, "status">;

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);
/** "1 order", "3 orders" — never "order(s)". */
const ordersWord = (n: number) => `${n} order${n === 1 ? "" : "s"}`;

/** Statuses an order can be marked Packed from in one tap. Confirmed/Processing → Packed is a pre-shipment move (state
 * machine T1): no stock, payment or customer SMS effect, so it needs no confirmation dialog — an Undo puts it back. */
export const PACKABLE_STATUSES: readonly OrderStatus[] = ["CONFIRMED", "PROCESSING"];
export const canMarkPacked = (o: Pick<Order, "status" | "deletedAt">) => !o.deletedAt && PACKABLE_STATUSES.includes(o.status);

/**
 * Every order command the list, the drawer and the detail page share — one implementation of each mutation, its
 * confirmation, its toast and its cache invalidation (previously duplicated between orders/page.tsx and the detail panel).
 * Commands only call the API; what is legal and what it does is decided server-side (and previewed from @clothing-brand/shared).
 * Mount the returned `dialogs` once.
 */
export function useOrderCommands({ onOpenOrder, onPurged }: { onOpenOrder?: (id: string) => void; onPurged?: (id: string) => void } = {}) {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [statusRequest, setStatusRequest] = useState<StatusChangeRequest | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
  const refresh = (orderId?: string) => invalidateOrderQueries(queryClient, orderId);

  /** Bulk outcomes come back as ids; the caller's own rows supply the order numbers. */
  function reportBulk(title: string, succeededLabel: string, orders: OrderRef[], outcome: BulkOrderOutcome, detailOk?: string) {
    const numberOf = new Map(orders.map((o) => [o.id, o.orderNumber]));
    const result: BulkResult = {
      title,
      succeededLabel,
      succeeded: outcome.succeeded.map((id) => ({ orderId: id, orderNumber: numberOf.get(id) ?? id, detail: detailOk })),
      failed: outcome.failed.map((f) => ({ orderId: f.id, orderNumber: f.orderNumber ?? numberOf.get(f.id) ?? f.id, detail: f.reason })),
    };
    if (result.failed.length === 0) toast.success(`${t(ordersWord(result.succeeded.length))}: ${t(succeededLabel).toLowerCase()}`);
    else setBulkResult(result);
  }

  // ── status ──────────────────────────────────────────────────────────────────
  const statusMutation = useMutation({
    mutationFn: ({ order, to, note }: { order: StatusChangeOrder; to: OrderStatus; note?: string }) =>
      adminOrdersApi.updateOrderStatus(order.id, to, note || undefined),
    onSuccess: (_, { order, to }) => {
      refresh(order.id);
      setStatusRequest(null);
      toast.success(fill(t("{order} moved to {status}"), { order: order.orderNumber, status: t(orderStatusLabel(to)) }));
    },
    onError: (err) => toast.error(errorText(err, "Failed to update order status")),
  });

  const bulkStatusMutation = useMutation({
    mutationFn: ({ orders, to, note }: { orders: StatusChangeOrder[]; to: OrderStatus; note?: string }) =>
      adminOrdersApi.bulkUpdateOrderStatus(orders.map((o) => o.id), to, note),
    // Each order is its own transaction server-side: some may commit before another is refused — refetch either way.
    onSettled: () => refresh(),
    onSuccess: (result, { orders, to }) => {
      setStatusRequest(null);
      reportBulk(
        fill(t("Move to {status}"), { status: t(orderStatusLabel(to)) }),
        "Updated",
        orders,
        { succeeded: [...result.updated, ...result.unchanged], failed: result.failed },
      );
    },
    onError: (err) => toast.error(errorText(err, "Bulk status update failed")),
  });

  // ── packed: one tap, Undo instead of a dialog ────────────────────────────────
  const packMutation = useMutation({
    mutationFn: async ({ orders }: { orders: StatusChangeOrder[]; undo?: boolean; to: OrderStatus }) => {
      return orders.length === 1
        ? adminOrdersApi.updateOrderStatus(orders[0]!.id, "PACKED").then(() => ({ updated: [orders[0]!.id], unchanged: [] as string[], failed: [] as BulkOrderOutcome["failed"] }))
        : adminOrdersApi.bulkUpdateOrderStatus(orders.map((o) => o.id), "PACKED");
    },
    onSettled: () => refresh(),
    onSuccess: (result, { orders }) => {
      const moved = orders.filter((o) => result.updated.includes(o.id));
      if (result.failed.length > 0) {
        reportBulk("Mark packed", "Packed", orders, { succeeded: [...result.updated, ...result.unchanged], failed: result.failed });
        return;
      }
      const label = moved.length === 1 ? fill(t("{order} packed"), { order: moved[0]!.orderNumber }) : t(`${moved.length || orders.length} orders packed`);
      toast.success(label, moved.length > 0 ? { action: { label: "Undo", onClick: () => undoPacked(moved) } } : undefined);
    },
    onError: (err) => toast.error(errorText(err, "Couldn't mark the order packed")),
  });

  /** Puts each order back to the status it had before Packed (grouped, one call per status). */
  async function undoPacked(orders: StatusChangeOrder[]) {
    const byStatus = new Map<OrderStatus, string[]>();
    for (const o of orders) byStatus.set(o.status, [...(byStatus.get(o.status) ?? []), o.id]);
    try {
      for (const [status, ids] of byStatus) await adminOrdersApi.bulkUpdateOrderStatus(ids, status, "Undo: not packed yet");
      toast.info(orders.length === 1 ? fill(t("{order} is back in {status}"), { order: orders[0]!.orderNumber, status: t(orderStatusLabel(orders[0]!.status)) }) : `${orders.length} orders put back`);
    } catch (err) {
      toast.error(errorText(err, "Couldn't undo — change the status on the order"));
    } finally {
      refresh();
    }
  }

  function markPacked(orders: StatusChangeOrder[]) {
    const packable = orders.filter(canMarkPacked);
    if (packable.length === 0) return;
    packMutation.mutate({ orders: packable, to: "PACKED" });
  }

  function requestStatusChange(orders: StatusChangeOrder[], to: OrderStatus) {
    if (orders.length === 0) return;
    if (orders.length === 1 && orders[0]!.status === to) return;
    // Packed from Confirmed/Processing has no effects to preview: do it now, with Undo.
    if (to === "PACKED" && orders.every(canMarkPacked)) return markPacked(orders);
    setStatusRequest({ orders, to });
  }

  function confirmStatusChange(note: string) {
    if (!statusRequest) return;
    const { orders, to } = statusRequest;
    if (orders.length === 1) statusMutation.mutate({ order: orders[0]!, to, note });
    else bulkStatusMutation.mutate({ orders, to, note });
  }

  // ── trash / restore / permanent delete ──────────────────────────────────────
  const trashMutation = useMutation({
    mutationFn: (order: OrderRef) => adminOrdersApi.deleteOrder(order.id),
    onSuccess: (_, order) => {
      refresh(order.id);
      toast.success(fill(t("{order} moved to Trash"), { order: order.orderNumber }));
    },
    onError: (err) => toast.error(errorText(err, "Failed to move the order to Trash")),
  });
  const restoreMutation = useMutation({
    mutationFn: (order: OrderRef) => adminOrdersApi.restoreOrder(order.id),
    onSuccess: (_, order) => {
      refresh(order.id);
      toast.success(fill(t("{order} restored"), { order: order.orderNumber }));
    },
    onError: (err) => toast.error(errorText(err, "Failed to restore the order")),
  });
  const purgeMutation = useMutation({
    mutationFn: (order: OrderRef) => adminOrdersApi.permanentlyDeleteOrder(order.id),
    onSuccess: (_, order) => {
      refresh();
      queryClient.removeQueries({ queryKey: orderKeys.detail(order.id) });
      toast.success(fill(t("{order} permanently deleted"), { order: order.orderNumber }));
      onPurged?.(order.id);
    },
    onError: (err) => toast.error(errorText(err, "Failed to permanently delete the order")),
  });
  const bulkTrashMutation = useMutation({
    mutationFn: (orders: OrderRef[]) => adminOrdersApi.bulkDeleteOrders(orders.map((o) => o.id)),
    onSettled: () => refresh(),
    onSuccess: (outcome, orders) => reportBulk("Move to Trash", "Moved to Trash", orders, outcome),
    onError: (err) => toast.error(errorText(err, "Bulk move to Trash failed")),
  });
  const bulkRestoreMutation = useMutation({
    mutationFn: (orders: OrderRef[]) => adminOrdersApi.bulkRestoreOrders(orders.map((o) => o.id)),
    onSettled: () => refresh(),
    onSuccess: (outcome, orders) => reportBulk("Restore from Trash", "Restored", orders, outcome),
    onError: (err) => toast.error(errorText(err, "Bulk restore failed")),
  });
  const bulkPurgeMutation = useMutation({
    mutationFn: (orders: OrderRef[]) => adminOrdersApi.bulkPermanentlyDeleteOrders(orders.map((o) => o.id)),
    onSettled: () => refresh(),
    onSuccess: (outcome, orders) => reportBulk("Delete permanently", "Deleted", orders, outcome),
    onError: (err) => toast.error(errorText(err, "Bulk permanent delete failed")),
  });

  /** Mirrors deleteOrder: only an order whose goods haven't left gives its reserved stock back. */
  const releasesStock = (o: TrashableOrder) => PRE_SHIPMENT_STATUSES.includes(o.status);

  async function trash(order: TrashableOrder) {
    const stock = releasesStock(order) ? ` ${t("Its reserved stock goes back to inventory.")}` : "";
    if (!(await confirm(`${fill(t("Move {order} to Trash?"), { order: order.orderNumber })}${stock} ${t("You can restore it from the Trash view.")}`, { confirmLabel: "Move to Trash" }))) return;
    trashMutation.mutate(order);
  }
  async function restore(order: TrashableOrder) {
    const stock = releasesStock(order) ? ` ${t("Its items are reserved again — if that stock has sold since, the restore is refused.")}` : "";
    if (!(await confirm(`${fill(t("Restore {order}?"), { order: order.orderNumber })}${stock}`, { confirmLabel: "Restore", tone: "default" }))) return;
    restoreMutation.mutate(order);
  }
  async function purge(order: OrderRef) {
    const ok = await confirm(fill(t("Permanently delete {order}? Its line items and history are removed forever — this cannot be undone."), { order: order.orderNumber }), {
      confirmLabel: "Delete forever",
      requireText: order.orderNumber,
      title: "Delete permanently",
    });
    if (ok) purgeMutation.mutate(order);
  }
  async function bulkTrash(orders: TrashableOrder[]) {
    const releasing = orders.filter(releasesStock).length;
    const stock = releasing > 0 ? ` ${t(`${releasing} of them still hold reserved stock, which goes back to inventory.`)}` : "";
    if (!(await confirm(`${fill(t("Move {orders} to Trash?"), { orders: t(ordersWord(orders.length)) })}${stock}`, { confirmLabel: "Move to Trash" }))) return;
    bulkTrashMutation.mutate(orders);
  }
  async function bulkRestore(orders: OrderRef[]) {
    if (!(await confirm(fill(t("Restore {orders}? Pre-shipment orders reserve their stock again; any whose stock has sold since are reported, not restored."), { orders: t(ordersWord(orders.length)) }), { confirmLabel: "Restore", tone: "default" }))) return;
    bulkRestoreMutation.mutate(orders);
  }
  async function bulkPurge(orders: OrderRef[]) {
    const ok = await confirm(fill(t("Permanently delete {orders}? Their line items and history are removed forever — this cannot be undone."), { orders: t(ordersWord(orders.length)) }), {
      confirmLabel: "Delete forever",
      requireText: "DELETE",
      title: "Delete permanently",
    });
    if (ok) bulkPurgeMutation.mutate(orders);
  }

  // ── courier ─────────────────────────────────────────────────────────────────
  const bookMutation = useMutation({
    mutationFn: (order: OrderRef) => adminOrdersApi.bookCourier(order.id),
    onSuccess: (_, order) => {
      refresh(order.id);
      toast.success(fill(t("{order} booked with {courier}"), { order: order.orderNumber, courier: COURIER_PROVIDER_LABEL }));
    },
    onError: (err) => toast.error(errorText(err, fill(t("Failed to book with {courier}"), { courier: COURIER_PROVIDER_LABEL }))),
  });
  const syncMutation = useMutation({
    mutationFn: (order: OrderRef) => adminOrdersApi.refreshCourierStatus(order.id),
    onSuccess: (_, order) => {
      refresh(order.id);
      toast.success("Courier status synced");
    },
    onError: (err) => toast.error(errorText(err, "Courier sync failed")),
  });
  const unlinkMutation = useMutation({
    mutationFn: (order: OrderRef) => adminOrdersApi.unlinkCourier(order.id),
    onSuccess: (_, order) => {
      refresh(order.id);
      toast.success("Courier booking unlinked — the order can be booked again");
    },
    onError: (err) => toast.error(errorText(err, "Failed to unlink the courier booking")),
  });
  const linkMutation = useMutation({
    mutationFn: ({ order, consignmentId, trackingCode, trackingLink }: { order: OrderRef; consignmentId: string; trackingCode: string; trackingLink?: string }) =>
      adminOrdersApi.linkCourier(order.id, { consignmentId, trackingCode, ...(trackingLink ? { trackingLink } : {}) }),
    onSuccess: (_, { order }) => {
      refresh(order.id);
      toast.success(fill(t("{order} linked to its {courier} parcel"), { order: order.orderNumber, courier: COURIER_PROVIDER_LABEL }));
    },
    onError: (err) => toast.error(errorText(err, fill(t("Failed to link the {courier} parcel"), { courier: COURIER_PROVIDER_LABEL }))),
  });
  const bulkBookMutation = useMutation({
    mutationFn: (orders: OrderRef[]) => adminOrdersApi.bulkBookCourier(orders.map((o) => o.id)),
    onSettled: () => refresh(),
    onSuccess: (r, orders) =>
      reportBulk(fill(t("Book with {courier}"), { courier: COURIER_PROVIDER_LABEL }), "Booked", orders, {
        succeeded: r.booked.map((b) => b.orderId),
        failed: r.failed.map((f) => ({ id: f.orderId, orderNumber: f.orderNumber, reason: f.reason })),
      }),
    onError: (err) => toast.error(errorText(err, "Bulk courier booking failed")),
  });
  const bulkSyncMutation = useMutation({
    mutationFn: (orders: OrderRef[]) => adminOrdersApi.bulkSyncCourier(orders.map((o) => o.id)),
    onSettled: () => refresh(),
    onSuccess: (r, orders) => {
      const statusById = new Map(r.synced.map((s) => [s.orderId, courierStatusLabel(s.courierStatus)]));
      const numberOf = new Map(orders.map((o) => [o.id, o.orderNumber]));
      const result: BulkResult = {
        title: "Sync courier status",
        succeededLabel: "Synced",
        succeeded: r.synced.map((s) => ({ orderId: s.orderId, orderNumber: s.orderNumber ?? numberOf.get(s.orderId) ?? s.orderId, detail: statusById.get(s.orderId) })),
        failed: r.failed.map((f) => ({ orderId: f.orderId, orderNumber: f.orderNumber, detail: f.reason })),
      };
      if (result.failed.length === 0) toast.success(`${t(ordersWord(result.succeeded.length))}: ${t("Synced").toLowerCase()}`);
      else setBulkResult(result);
    },
    onError: (err) => toast.error(errorText(err, "Bulk courier sync failed")),
  });
  // Parcels booked on another courier account (YG's Steadfast before Tahafi had its own): stop checking them, or start again.
  const externalMutation = useMutation({
    mutationFn: ({ orders, external }: { orders: OrderRef[]; external: boolean }) =>
      adminOrdersApi.setCourierExternal(
        orders.map((o) => o.id),
        external,
      ),
    onSettled: () => refresh(),
    onSuccess: (r, { orders, external }) =>
      reportBulk(external ? "Booked on another courier account" : "Check on our courier account", external ? "Marked" : "Checking again", orders, {
        succeeded: r.updated,
        failed: r.skipped.map((s) => ({ id: s.orderId, orderNumber: s.orderNumber, reason: s.reason })),
      }),
    onError: (err) => toast.error(errorText(err, "Couldn't change the courier account")),
  });
  // "The rider took these" — handover without a scanner, through a dispatch batch on the server (same checks and audit).
  const handOverMutation = useMutation({
    mutationFn: (orders: OrderRef[]) => parcelScansApi.handOverFromList(orders.map((o) => o.id)),
    onSettled: () => refresh(),
    onSuccess: (r, orders) => {
      const skipped = new Map(r.skipped.map((s) => [s.orderNumber, s.message]));
      const result: BulkResult = {
        title: "Handed to the rider",
        succeededLabel: "Handed over",
        succeeded: orders.filter((o) => !skipped.has(o.orderNumber)).map((o) => ({ orderId: o.id, orderNumber: o.orderNumber })),
        failed: orders.filter((o) => skipped.has(o.orderNumber)).map((o) => ({ orderId: o.id, orderNumber: o.orderNumber, detail: skipped.get(o.orderNumber) })),
      };
      if (result.failed.length === 0) toast.success(`${r.handedOver} parcel${r.handedOver === 1 ? "" : "s"} handed to the rider`);
      else setBulkResult(result);
    },
    onError: (err) => toast.error(errorText(err, "Couldn't record the handover")),
  });
  async function handOver(orders: OrderRef[]) {
    const n = orders.length;
    const ok = await confirm(`Mark ${n} parcel${n === 1 ? "" : "s"} as handed to the rider? Use this when the rider has them in hand. Parcels that aren't booked or were already handed over are left as they are.`, {
      confirmLabel: "Rider has them",
      tone: "default",
    });
    if (ok) handOverMutation.mutate(orders);
  }

  const scoreMutation = useMutation({
    mutationFn: ({ orders }: { orders: OrderRef[]; quiet?: boolean }) => adminOrdersApi.bulkCheckDeliveryScore(orders.map((o) => o.id)),
    onSettled: () => refresh(),
    onSuccess: (r, { quiet }) => {
      if (quiet) {
        if (r.failed.length > 0) toast.error(r.failed[0]!.reason);
        return;
      }
      const result: BulkResult = {
        title: "Delivery score check",
        succeededLabel: "Checked",
        succeeded: r.checked.map((c) => ({
          orderId: c.orderId,
          orderNumber: c.orderNumber,
          detail: `${c.successRate === null ? t("No history") : `${c.successRate}%`} (${t(`${c.volumeRange ?? c.totalParcels} parcel${(c.volumeRange ?? String(c.totalParcels)) === "1" ? "" : "s"}`)})`,
        })),
        failed: r.failed.map((f) => ({ orderId: f.orderId, orderNumber: f.orderNumber, detail: f.reason })),
      };
      setBulkResult(result);
    },
    onError: (err) => toast.error(errorText(err, "Delivery score check failed")),
  });

  /** `codToCollect` is the ledger's figure when the caller has it (detail view); a list row doesn't, so it isn't guessed. */
  async function bookCourier(order: OrderRef & Pick<Order, "customerName" | "customerPhone"> & { deliveryScore?: DeliveryScore | null }, codToCollect?: number) {
    // A Risky courier record (2026-12-08) asks once more, with its reasons — a signal for the person, never a block.
    // The same verdict as the row's badge: Steadfast's record and this store's own history with the customer.
    const orderRisk = await getOrderRisk([order.id]).then((r) => r.orders[order.id] ?? null).catch(() => null);
    const history = orderRisk?.history ?? null;
    const trust = order.deliveryScore || history ? courierTrust({ score: order.deliveryScore ?? null, history }) : null;
    // High order risk (docs/METRICS_REGISTRY.md §4.8 — weak courier score, refusals here, a new number on a website
    // order): most of these come back unless someone called first. Asked once more, never blocked.
    const callFirst = orderRisk?.level === "high" && !orderRisk.trusted ? orderRisk.reasons : null;
    const risky = trust?.level === "RISKY" || Boolean(callFirst);
    const cod =
      codToCollect === undefined
        ? t("The courier collects the order's balance due, as calculated by the server at booking.")
        : t(`COD to collect: ${formatPrice(codToCollect)}.`);
    const ok = await confirm(`${fill(t("Book delivery with {courier} for {customer}?"), { courier: COURIER_PROVIDER_LABEL, customer: `${order.customerName} (${order.customerPhone})` })} ${cod}`, {
      confirmLabel: callFirst ? "Called — book" : risky ? "Book anyway" : "Book courier",
      tone: risky ? "danger" : "default",
      title: callFirst ? "Call before booking" : risky ? "Risky courier record" : "Book courier",
      details: (
        <div className="space-y-2">
          {callFirst && (
            <div className="rounded-lg border border-danger-100 bg-danger-soft px-3 py-2 text-sm text-danger-fg" data-testid="book-call-first">
              <p className="font-semibold"><UiText>High return risk — confirm on a call before it ships.</UiText></p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                {callFirst.map((r) => (
                  <li key={r}>{courierReason(t, r)}</li>
                ))}
              </ul>
            </div>
          )}
          {trust?.level === "RISKY" && (
            <div className="rounded-lg border border-danger-100 bg-danger-soft px-3 py-2 text-sm text-danger-fg" data-testid="book-risky-warning">
              <p className="font-semibold">
                <UiText>{COURIER_TRUST_LEVEL_LABEL.RISKY}</UiText>
                {trust.pct !== null && ` · ${t(`${trust.pct}% likely delivered`)}`} — <UiText>think about asking the delivery charge in advance.</UiText>
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                {trust.reasons.map((r) => (
                  <li key={r}>{courierReason(t, r)}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-fg-muted"><UiText>A pre-shipment order moves to Packed once booked. Name, address and price lock until the booking is unlinked.</UiText></p>
        </div>
      ),
    });
    if (ok) bookMutation.mutate(order);
  }
  async function bulkBook(orders: OrderRef[]) {
    // Up to 100 orders per risk call; a failure leaves the warning out rather than the booking.
    const risks = await getOrderRisk(orders.slice(0, 100).map((o) => o.id)).then((r) => r.orders).catch((): Record<string, OrderRisk> => ({}));
    const highRisk = orders.filter((o) => risks[o.id]?.level === "high" && !risks[o.id]?.trusted);
    const ok = await confirm(fill(t("Book {orders} with {courier}? Orders already booked, closed or in Trash are skipped and reported."), { orders: t(ordersWord(orders.length)), courier: COURIER_PROVIDER_LABEL }), {
      confirmLabel: highRisk.length ? "Book all anyway" : "Book courier",
      tone: highRisk.length ? "danger" : "default",
      title: "Book courier",
      ...(highRisk.length
        ? {
            details: (
              <div className="rounded-lg border border-danger-100 bg-danger-soft px-3 py-2 text-sm text-danger-fg" data-testid="bulk-book-high-risk">
                <p className="font-semibold"><UiText>{highRisk.length} high return risk — call before booking:</UiText></p>
                <p className="mt-1 text-xs">{highRisk.map((o) => o.orderNumber).join(", ")}</p>
              </div>
            ),
          }
        : {}),
    });
    if (ok) bulkBookMutation.mutate(orders);
  }
  /** Booking while no courier is connected: say why and where it is fixed, rather than failing or hiding the action. */
  async function explainCourierNotConnected() {
    const open = await confirm(
      fill(t("{courier} isn't connected to this store yet, so orders can't be booked from here. Add its API keys in Settings › Integrations."), { courier: COURIER_PROVIDER_LABEL }),
      { title: "Courier not connected", confirmLabel: "Add API keys", tone: "default" },
    );
    if (open) router.push("/admin/settings?pane=integrations");
  }
  async function unlinkCourier(order: OrderRef) {
    const ok = await confirm(
      fill(t("Unlink the courier booking of {order}? Only do this if the consignment was cancelled or deleted in the courier's own panel — nothing is cancelled on the courier's side; the link here is cleared so the order can be booked again."), { order: order.orderNumber }),
      { confirmLabel: "Unlink booking", title: "Unlink courier booking" },
    );
    if (ok) unlinkMutation.mutate(order);
  }

  function printLabels(ids: string[]) {
    sessionStorage.setItem(adminOrdersApi.PRINT_LABEL_ORDER_IDS_KEY, JSON.stringify(ids));
    router.push("/admin/orders/print-labels");
  }

  /** Product-wise pick list + packing sheets for the selection (docs/WAREHOUSE_OPERATIONS.md §3). */
  function openPickList(ids: string[]) {
    sessionStorage.setItem(PICK_LIST_ORDER_IDS_KEY, JSON.stringify(ids));
    router.push("/admin/orders/pick-list");
  }

  const dialogs: ReactNode = (
    <>
      {confirmDialog}
      <StatusChangeDialog
        request={statusRequest}
        pending={statusMutation.isPending || bulkStatusMutation.isPending}
        onCancel={() => setStatusRequest(null)}
        onConfirm={confirmStatusChange}
      />
      <BulkResultDialog result={bulkResult} onClose={() => setBulkResult(null)} onOpenOrder={(id) => onOpenOrder?.(id)} />
    </>
  );

  return {
    dialogs,
    confirm,
    requestStatusChange,
    markPacked,
    trash,
    restore,
    purge,
    bulkTrash,
    bulkRestore,
    bulkPurge,
    bookCourier,
    bulkBook,
    explainCourierNotConnected,
    syncCourier: (order: OrderRef) => syncMutation.mutate(order),
    bulkSync: (orders: OrderRef[]) => bulkSyncMutation.mutate(orders),
    setCourierExternal: (orders: OrderRef[], external: boolean) => externalMutation.mutate({ orders, external }),
    unlinkCourier,
    linkCourier: (order: OrderRef, consignmentId: string, trackingCode: string, trackingLink?: string) =>
      linkMutation.mutate({ order, consignmentId, trackingCode, trackingLink }),
    checkDeliveryScore: (orders: OrderRef[], quiet = false) => scoreMutation.mutate({ orders, quiet }),
    printLabels,
    openPickList,
    handOver,
    pending: {
      handOver: handOverMutation.isPending,
      pack: packMutation.isPending,
      status: statusMutation.isPending || bulkStatusMutation.isPending,
      trash: trashMutation.isPending || bulkTrashMutation.isPending,
      restore: restoreMutation.isPending || bulkRestoreMutation.isPending,
      purge: purgeMutation.isPending || bulkPurgeMutation.isPending,
      book: bookMutation.isPending || bulkBookMutation.isPending,
      sync: syncMutation.isPending || bulkSyncMutation.isPending,
      external: externalMutation.isPending,
      unlink: unlinkMutation.isPending,
      link: linkMutation.isPending,
      score: scoreMutation.isPending,
      /** The single order whose delivery score is being checked, for a per-row spinner. */
      scoreOrderId: scoreMutation.isPending && scoreMutation.variables?.orders.length === 1 ? scoreMutation.variables.orders[0]!.id : null,
    },
  };
}

export type OrderCommands = ReturnType<typeof useOrderCommands>;
