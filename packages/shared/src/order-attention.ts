import { MONEY_HELD_PAYMENT_STATUSES } from "./engines/payment-ledger";
import { ALERT_NUMBERS } from "./alert-numbers";
import { PRE_SHIPMENT_STATUSES, canTransitionOrder } from "./order-state";
import type { OrderStatus } from "./schemas/order";
import { readBdAddress, type BdPlace } from "./country/bd";

/**
 * Blueprint V2 P0 — one definition, shared by the order screens (list row, detail, preview) and the AI assistant:
 *  - suggestedNextOrderStatus: the obvious next step on the happy path, offered only when the state machine allows it;
 *  - orderAttentionItems: what about an order needs someone's attention, most urgent first. Each item restates a server
 *    fact (status, payment status, ledger summary, courier sync state, return requests) — nothing is computed beyond
 *    comparing them. Works on a list row (no ledger summary) and on the full detail.
 */

// The happy path only suggests; whether a move is allowed at all is the state machine's call.
const HAPPY_PATH: readonly OrderStatus[] = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED"];

export function suggestedNextOrderStatus(current: OrderStatus): OrderStatus | null {
  const i = HAPPY_PATH.indexOf(current);
  const next = i === -1 ? undefined : HAPPY_PATH[i + 1];
  return next && canTransitionOrder(current, next) ? next : null;
}

/**
 * The one obvious next step for an order (Blueprint V2 K6) — the primary button on the order page, the preview and the
 * phone sticky bar. A status move only when the state machine allows it; courier booking only when a courier is set up
 * and the order isn't booked yet; reconciling a partial delivery; and, when nothing else applies, money owed back.
 */
export type PrimaryOrderAction =
  | { kind: "transition"; to: OrderStatus; label: string }
  | { kind: "book_courier"; label: string }
  | { kind: "reconcile"; label: string }
  | { kind: "record_refund"; label: string };

const TRANSITION_LABEL: Partial<Record<OrderStatus, string>> = { CONFIRMED: "Confirm order", PACKED: "Mark packed", SHIPPED: "Mark shipped" };

export function primaryOrderAction(
  order: Pick<OrderAttentionFacts, "status" | "courierConsignmentId" | "partialDeliveryReconciledAt" | "payment"> & {
    courierSyncError?: string | null;
    holdUntil?: string | Date | null;
  },
  opts: { courierAvailable: boolean },
): PrimaryOrderAction | null {
  // On hold (docs/ORDER_HOLD.md): the hold banner's "End hold" is the next step, nothing moves the order on before it.
  if (order.holdUntil && (order.status === "PENDING" || order.status === "CONFIRMED")) return null;
  const move = (to: OrderStatus): PrimaryOrderAction | null =>
    canTransitionOrder(order.status, to) ? { kind: "transition", to, label: TRANSITION_LABEL[to] ?? `Mark ${to.toLowerCase()}` } : null;
  let action: PrimaryOrderAction | null = null;
  switch (order.status) {
    case "PENDING":
      action = move("CONFIRMED");
      break;
    case "CONFIRMED":
    case "PROCESSING":
      // A lost booking is linked from Delivery & courier, never re-booked from the header (it would send a second parcel).
      if (isCourierBookingLost(order)) break;
      action = opts.courierAvailable && !order.courierConsignmentId ? { kind: "book_courier", label: "Book courier" } : move("PACKED");
      break;
    case "PACKED":
      action = move("SHIPPED");
      break;
    case "PARTIALLY_DELIVERED":
      if (!order.partialDeliveryReconciledAt) action = { kind: "reconcile", label: "Reconcile returned units" };
      break;
  }
  if (!action && (order.payment?.refundDue ?? 0) > 0) action = { kind: "record_refund", label: "Record refund" };
  return action;
}

/** The booking was sent but the courier's answer was lost (its 500 / a timeout): the parcel may exist on the courier's
 * side. Mirrors the API's flag (modules/courier/courier.service.ts COURIER_OUTCOME_UNKNOWN_PREFIX). */
export function isCourierBookingLost(order: { courierConsignmentId: string | null; courierSyncError?: string | null }) {
  return !order.courierConsignmentId && (order.courierSyncError ?? "").startsWith("Booking outcome unknown");
}

/** What an order with no next step of its own is waiting for, in one line — so a page without a main button doesn't look
 * broken. Null when there is a next step, when the hold banner already says it, and when the order is finished. */
export function orderWaitingFor(order: {
  status: OrderStatus;
  courierConsignmentId: string | null;
  courierSyncError?: string | null;
  holdUntil?: string | Date | null;
}): string | null {
  if (order.status === "SHIPPED") {
    return order.courierConsignmentId ? "Waiting for the courier to deliver it." : "When the customer has it, set Delivered in Change status.";
  }
  if ((order.status === "CONFIRMED" || order.status === "PROCESSING") && !order.holdUntil && isCourierBookingLost(order)) {
    return "The courier booking may be lost. Link it in Delivery & courier.";
  }
  return null;
}

export interface OrderAttentionFacts {
  status: OrderStatus;
  paymentStatus: string;
  courierConsignmentId: string | null;
  courierStatus: string | null;
  courierSyncError: string | null;
  followUpAt: string | Date | null;
  /** Order hold (docs/ORDER_HOLD.md): its own banner says when; the callback it sets isn't repeated here. */
  holdUntil?: string | Date | null;
  partialDeliveryReconciledAt: string | Date | null;
  /** The ledger summary — present on the detail, absent on list rows. */
  payment?: { refundDue: number; refundPending: number } | null;
  returnRequests?: ReadonlyArray<{ status: string; type: string }> | null;
  /** Another open order from the same phone placed close together (the API's duplicate check), if any. */
  possibleDuplicateOf?: { id: string; orderNumber: string; withinHours?: number } | null;
  /** The delivery address line, for the short-address check (left out → no check). */
  shippingAddressLine?: string | null;
  /** Customer details changed after the courier was booked; the courier still has the old ones. */
  courierUpdateNeeded?: boolean;
  /** District and thana as on the order, for the thana checks (readBdAddress; left out → no check). */
  shippingDistrict?: string | null;
  shippingArea?: string | null;
}

const placeText = (p: BdPlace) => `${p.area}, ${p.district}`;

/** Thana problems a rider would hit, before the parcel is booked: none given or read, a name several districts share, or a
 * picked thana / district the written address contradicts. Advisory, like the short-address check. */
function thanaItems(order: OrderAttentionFacts): OrderAttentionItem[] {
  if (order.shippingArea === undefined || order.shippingAddressLine === undefined) return [];
  const read = readBdAddress({ addressLine: order.shippingAddressLine, district: order.shippingDistrict, area: order.shippingArea });
  const items: OrderAttentionItem[] = [];
  for (const issue of read.issues) {
    if (issue.code === "AREA_MISMATCH") {
      items.push({ key: "thana-mismatch", tone: "warning", label: "Thana doesn't match address", detail: `Picked ${placeText(issue.picked)}, but the address says ${placeText(issue.written)} — ask which is right.` });
    } else if (issue.code === "DISTRICT_MISMATCH") {
      items.push({ key: "district-mismatch", tone: "warning", label: "District doesn't match address", detail: `Picked ${issue.picked}, but the address says ${issue.written} — ask which is right.` });
    } else if (issue.code === "AREA_UNCLEAR") {
      const name = issue.choices[0]!.area;
      items.push({ key: "thana-unclear", tone: "warning", label: `Which ${name}?`, detail: `${name} is in ${issue.choices.map((c) => c.district).join(", ")} — ask the customer which one.` });
    } else if (issue.code === "AREA_MISSING") {
      items.push({ key: "thana-missing", tone: "warning", label: "Thana missing", detail: "Ask for the thana on the call — the courier sorts parcels by it." });
    }
  }
  return items;
}

/** An address a rider can't find a house from: under 12 characters, or fewer than three words ("Mirpur", "Uttara 10").
 * Advisory only — it asks staff to check before booking; nothing is blocked. */
export function addressLooksShort(line: string | null | undefined): boolean {
  const text = (line ?? "").trim();
  if (text.length < 12) return true;
  return text.split(/[\s,]+/).filter(Boolean).length < 3;
}

export interface OrderAttentionItem {
  key: string;
  tone: "danger" | "warning" | "info";
  label: string;
  detail?: string;
}

/** How amounts and times are written — the caller's (the web's store formatters, the assistant's). */
export interface AttentionFormat {
  price: (amount: number) => string;
  dateTime: (at: string | Date) => string;
}

const moneyHeld = (paymentStatus: string) => (MONEY_HELD_PAYMENT_STATUSES as readonly string[]).includes(paymentStatus);

export function orderAttentionItems(order: OrderAttentionFacts, fmt: AttentionFormat, now = new Date()): OrderAttentionItem[] {
  const items: OrderAttentionItem[] = [];
  const refundDue = order.payment?.refundDue ?? 0;
  const owed = refundDue > 0 ? `${fmt.price(refundDue)} is owed back to the customer.` : "A refund may be owed.";

  if (order.status === "CANCELLED" && moneyHeld(order.paymentStatus)) {
    items.push({ key: "cancelled-paid", tone: "danger", label: "Cancelled but paid", detail: owed });
  } else if (order.status === "RETURNED" && moneyHeld(order.paymentStatus)) {
    items.push({ key: "returned-refund", tone: "danger", label: "Returned — refund due", detail: owed });
  } else if (refundDue > 0) {
    items.push({ key: "refund-due", tone: "warning", label: "Refund owed", detail: owed });
  }
  const refundPending = order.payment?.refundPending ?? 0;
  if (refundPending > 0) {
    items.push({ key: "refund-pending", tone: "warning", label: "Refund not paid out yet", detail: `${fmt.price(refundPending)} recorded as owed.` });
  }
  // Same scope as the server's "Courier issues" queue: only a parcel still on its way.
  const inFlight = PRE_SHIPMENT_STATUSES.includes(order.status) || order.status === "SHIPPED";
  if (inFlight && isCourierBookingLost(order)) {
    items.push({ key: "courier-lost-booking", tone: "danger", label: "Courier booking not confirmed", detail: "Steadfast may already have this parcel — link it from Delivery & courier before booking again." });
  }
  if (inFlight && order.courierConsignmentId && order.courierSyncError) {
    items.push({ key: "courier-sync", tone: "danger", label: "Courier sync failing", detail: order.courierSyncError });
  }
  if (inFlight && order.courierConsignmentId && order.courierStatus === "hold") {
    items.push({ key: "courier-hold", tone: "warning", label: "Courier put the parcel on hold", detail: "Often an address or phone issue — check with the courier." });
  }
  if (order.status === "PARTIALLY_DELIVERED" && !order.partialDeliveryReconciledAt) {
    items.push({ key: "partial", tone: "warning", label: "Partial delivery to reconcile", detail: "Declare which units came back so stock is restored." });
  }
  if (order.paymentStatus === "FAILED") items.push({ key: "payment-failed", tone: "warning", label: "Payment failed" });
  if (order.status === "PENDING" && order.followUpAt && !order.holdUntil) {
    const due = new Date(order.followUpAt) <= now;
    items.push({ key: "follow-up", tone: due ? "warning" : "info", label: due ? "Follow-up call due" : "Follow-up scheduled", detail: fmt.dateTime(order.followUpAt) });
  }
  const beforeShipping = PRE_SHIPMENT_STATUSES.includes(order.status);
  if (beforeShipping && order.possibleDuplicateOf) {
    items.push({
      key: "possible-duplicate",
      tone: "warning",
      // The order number's own code (ORD-20261119-O7XUQW → O7XUQW) fits a list chip; the detail names it in full.
      label: `Possible duplicate · ${order.possibleDuplicateOf.orderNumber.split("-").pop()}`,
      detail: `The same phone placed ${order.possibleDuplicateOf.orderNumber} within ${order.possibleDuplicateOf.withinHours ?? ALERT_NUMBERS.duplicateOrderHours.fallback} hours — check with the customer before confirming or booking both.`,
    });
  }
  if (beforeShipping && !order.courierConsignmentId && order.shippingAddressLine !== undefined && addressLooksShort(order.shippingAddressLine)) {
    items.push({ key: "address-short", tone: "warning", label: "Address looks short", detail: "Ask for the house, road and a landmark before booking — the rider needs them." });
  }
  if (beforeShipping && !order.courierConsignmentId) items.push(...thanaItems(order));
  if (order.courierUpdateNeeded) {
    items.push({ key: "courier-update", tone: "danger", label: "Tell courier: details changed", detail: "Phone or address changed after booking — send the change to Steadfast, then mark it told." });
  }
  const pendingRequests = order.returnRequests?.filter((r) => r.status === "PENDING") ?? [];
  if (pendingRequests.length > 0) {
    items.push({
      key: "return-request",
      tone: "warning",
      label: pendingRequests.some((r) => r.type === "EXCHANGE") ? "Exchange request awaiting review" : "Return request awaiting review",
    });
  }
  return items;
}
