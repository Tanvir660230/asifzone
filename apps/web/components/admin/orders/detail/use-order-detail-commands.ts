"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  AdjustOrderPriceInput,
  ReclassifyPaymentInput,
  ReceiveReturnedParcelInput,
  ReconcilePartialDeliveryInput,
  RecordPaymentInput,
  RecordRefundInput,
  UpdateOrderDetailsInput,
} from "@clothing-brand/shared";
import { toast } from "@/components/ui/toast";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { priceApprovalKeys } from "@/lib/api/price-approvals";
import * as paymentsAdminApi from "@/lib/api/payments-admin";
import { ApiError } from "@/lib/api-client";
import { idempotencyKeyFor, settleIdempotencyKey } from "@/lib/idempotency";
import { invalidateOrderQueries } from "../order-domain";

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

/** The commands only the order detail issues (details, follow-up, price, reconciliation, refunds, payments). Each one calls
 * its API endpoint and refreshes the order — validation, guards and amounts are the server's. */
export function useOrderDetailCommands(orderId: string) {
  const queryClient = useQueryClient();
  const refresh = () => invalidateOrderQueries(queryClient, orderId);
  const fail = (fallback: string) => (err: unknown) => toast.error(errorText(err, fallback));

  const details = useMutation({
    mutationFn: (input: UpdateOrderDetailsInput) => adminOrdersApi.updateOrderDetails(orderId, input),
    onSuccess: () => {
      refresh();
      toast.success("Order updated");
    },
    onError: fail("Failed to save"),
  });
  const hold = useMutation({
    mutationFn: ({ followUpAt, note }: { followUpAt: Date; note?: string }) => adminOrdersApi.holdOrder(orderId, followUpAt.toISOString(), note),
    onSuccess: () => {
      refresh();
      toast.success("Follow-up scheduled");
    },
    onError: fail("Failed to schedule the follow-up"),
  });
  const clearHold = useMutation({
    mutationFn: () => adminOrdersApi.clearOrderHold(orderId),
    onSuccess: () => {
      refresh();
      toast.success("Follow-up cleared");
    },
    onError: fail("Failed to clear the follow-up"),
  });
  const price = useMutation({
    mutationFn: (input: AdjustOrderPriceInput) => adminOrdersApi.adjustOrderPrice(orderId, input),
    onSuccess: (res) => {
      refresh();
      void queryClient.invalidateQueries({ queryKey: priceApprovalKeys.order(orderId) });
      // ERP OS W4: over the owner's limit — nothing changed yet; the owner decides.
      if (res.pendingApproval) toast.success("Sent to the owner for OK — the price changes once approved");
      else toast.success("Price adjusted");
    },
    onError: fail("Failed to adjust the price"),
  });
  const reconcile = useMutation({
    mutationFn: (input: ReconcilePartialDeliveryInput) => adminOrdersApi.reconcilePartialDelivery(orderId, input),
    onSuccess: () => {
      refresh();
      toast.success("Partial delivery reconciled");
    },
    onError: fail("Failed to reconcile"),
  });
  // A parcel cancelled after it shipped: its units go back into stock only once it is physically here (inventory recovery F-d).
  const receiveReturn = useMutation({
    mutationFn: (input: ReceiveReturnedParcelInput) => adminOrdersApi.receiveReturnedParcel(orderId, input),
    onSuccess: (_data, input) => {
      refresh();
      const off = (input.lines ?? []).reduce((n, l) => n + (l.damaged ?? 0) + (l.lost ?? 0), 0);
      toast.success(off ? "Parcel received — good units are back in stock, the rest written off" : "Parcel received — units are back in stock");
    },
    onError: fail("Failed to receive the parcel"),
  });
  // Money-creating commands carry an Idempotency-Key: a retry of the same submission is recorded once (Phase 9).
  const refund = useMutation({
    mutationFn: (input: RecordRefundInput) => paymentsAdminApi.createRefund(orderId, input, idempotencyKeyFor(`refund:${orderId}`, input)),
    onSuccess: () => {
      settleIdempotencyKey(`refund:${orderId}`);
      refresh();
      toast.success("Refund recorded");
    },
    onError: fail("Failed to record the refund"),
  });
  // Moves money owed back to the customer's store balance (docs/ORDER_ADJUSTMENTS.md §4) — idempotent like a refund.
  const storeCredit = useMutation({
    mutationFn: (input: { amount?: number; reason: string }) =>
      paymentsAdminApi.creditToStoreBalance(orderId, input, idempotencyKeyFor(`store-credit:${orderId}`, input)),
    onSuccess: () => {
      settleIdempotencyKey(`store-credit:${orderId}`);
      refresh();
      toast.success("Added to the customer's store balance");
    },
    onError: fail("Failed to add store credit"),
  });
  const completeRefund = useMutation({
    mutationFn: (refundId: string) => paymentsAdminApi.completeRefund(orderId, refundId, {}),
    onSuccess: () => {
      refresh();
      toast.success("Refund marked as paid out");
    },
    onError: fail("Failed to complete the refund"),
  });
  const payment = useMutation({
    mutationFn: (input: RecordPaymentInput) => paymentsAdminApi.recordPayment(orderId, input, idempotencyKeyFor(`payment:${orderId}`, input)),
    onSuccess: (_data, input) => {
      settleIdempotencyKey(`payment:${orderId}`);
      refresh();
      toast.success(input.kind === "RETURN_CHARGE" ? "Return charge recorded" : "Payment recorded");
    },
    onError: fail("Failed to record the payment"),
  });
  // A refused parcel's return charge is not owed back (docs/PAYMENT_LEDGER.md §5a) — re-marks a payment either way.
  const remark = useMutation({
    mutationFn: ({ paymentId, ...input }: ReclassifyPaymentInput & { paymentId: string }) => paymentsAdminApi.reclassifyPayment(orderId, paymentId, input),
    onSuccess: (_data, input) => {
      refresh();
      toast.success(input.purpose === "RETURN_CHARGE" ? "Marked as the return charge" : "Marked as order money");
    },
    onError: fail("Failed to change the payment"),
  });
  // A COD / manual payment entered by mistake. PAYOUT_COVERS_PAYMENT is answered in the form (confirm), not toasted.
  const voidPayment = useMutation({
    mutationFn: ({ paymentId, ...input }: { paymentId: string; reason: string; confirmPayout?: boolean }) => paymentsAdminApi.voidPayment(orderId, paymentId, input),
    onSuccess: () => {
      refresh();
      toast.success("Payment cancelled");
    },
    onError: (err: unknown) => {
      if (payoutCovers(err)) return;
      fail("Failed to cancel the payment")(err);
    },
  });

  const courierTold = useMutation({
    mutationFn: () => adminOrdersApi.courierUpdateDone(orderId),
    onSuccess: () => {
      refresh();
      toast.success("Marked as told to the courier");
    },
    onError: fail("Failed to save"),
  });

  return { details, hold, clearHold, price, reconcile, receiveReturn, refund, completeRefund, payment, remark, voidPayment, storeCredit, courierTold };
}

/** The server refused to cancel courier money a posted payout covers until the person confirms. */
export function payoutCovers(err: unknown): boolean {
  const d = (err as { details?: { code?: string } } | null)?.details;
  return Boolean(d && d.code === "PAYOUT_COVERS_PAYMENT");
}

export type OrderDetailCommands = ReturnType<typeof useOrderDetailCommands>;
