import { describe, it, expect } from "vitest";
import { addressLooksShort, orderAttentionItems, orderWaitingFor, primaryOrderAction, suggestedNextOrderStatus, type OrderAttentionFacts } from "@clothing-brand/shared";

// Blueprint V2 P0: one definition of "what needs attention on this order" and "the obvious next step", shared by the
// order screens and the AI assistant.

const fmt = { price: (n: number) => `৳${n}`, dateTime: (at: string | Date) => new Date(at).toISOString().slice(0, 16) };
const base: OrderAttentionFacts = {
  status: "CONFIRMED",
  paymentStatus: "UNPAID",
  courierConsignmentId: null,
  courierStatus: null,
  courierSyncError: null,
  followUpAt: null,
  partialDeliveryReconciledAt: null,
};

describe("addressLooksShort", () => {
  it("one or two words, or under 12 characters, is short; a real address is not (Bangla too)", () => {
    for (const a of ["Mirpur", "Uttara 10", "  ", "Dhaka bazar"]) expect(addressLooksShort(a), a).toBe(true);
    for (const a of ["House 12, Road 5, Mirpur 10", "বাসা ১২, রোড ৫, মিরপুর ১০", "Village Kalia, Post office Kalia, near the school"]) expect(addressLooksShort(a), a).toBe(false);
  });
});

describe("suggestedNextOrderStatus", () => {
  it("follows the happy path while the state machine allows it", () => {
    expect(suggestedNextOrderStatus("PENDING")).toBe("CONFIRMED");
    expect(suggestedNextOrderStatus("PACKED")).toBe("SHIPPED");
    expect(suggestedNextOrderStatus("SHIPPED")).toBe("DELIVERED");
  });
  it("suggests nothing at the end of the path or off it", () => {
    expect(suggestedNextOrderStatus("DELIVERED")).toBeNull();
    expect(suggestedNextOrderStatus("CANCELLED")).toBeNull();
  });
});

describe("orderAttentionItems", () => {
  it("nothing for a healthy order", () => {
    expect(orderAttentionItems(base, fmt)).toEqual([]);
    expect(orderAttentionItems({ ...base, shippingAddressLine: "House 12, Road 5, Sector 7, near the water tank" }, fmt)).toEqual([]);
  });

  it("a possible duplicate (same phone, another open order within 48 h) is flagged until it ships", () => {
    const dup = { ...base, possibleDuplicateOf: { id: "o2", orderNumber: "ORD-2" } };
    expect(orderAttentionItems(dup, fmt)).toEqual([expect.objectContaining({ key: "possible-duplicate", tone: "warning", label: "Possible duplicate · 2", detail: expect.stringContaining("ORD-2 ") })]);
    expect(orderAttentionItems({ ...dup, status: "SHIPPED" }, fmt)).toEqual([]);
  });

  it("a short address is flagged before booking, not after", () => {
    expect(orderAttentionItems({ ...base, shippingAddressLine: "Mirpur" }, fmt)).toEqual([expect.objectContaining({ key: "address-short", tone: "warning" })]);
    expect(orderAttentionItems({ ...base, shippingAddressLine: "Mirpur", courierConsignmentId: "c1" }, fmt)).toEqual([]);
  });

  it("cancelled with money held is the most urgent item, with the amount owed", () => {
    const items = orderAttentionItems({ ...base, status: "CANCELLED", paymentStatus: "PAID", payment: { refundDue: 1200, refundPending: 0 } }, fmt);
    expect(items[0]).toMatchObject({ key: "cancelled-paid", tone: "danger", detail: "৳1200 is owed back to the customer." });
  });

  it("flags courier trouble only while the parcel is still on its way", () => {
    const shipped = { ...base, status: "SHIPPED" as const, courierConsignmentId: "C1", courierStatus: "hold", courierSyncError: "timeout" };
    expect(orderAttentionItems(shipped, fmt).map((i) => i.key)).toEqual(["courier-sync", "courier-hold"]);
    expect(orderAttentionItems({ ...shipped, status: "DELIVERED" }, fmt)).toEqual([]);
  });

  it("a follow-up is a warning once due, info before", () => {
    const now = new Date("2026-10-08T10:00:00Z");
    const due = orderAttentionItems({ ...base, status: "PENDING", followUpAt: "2026-10-08T09:00:00Z" }, fmt, now);
    const later = orderAttentionItems({ ...base, status: "PENDING", followUpAt: "2026-10-09T09:00:00Z" }, fmt, now);
    expect(due[0]).toMatchObject({ key: "follow-up", tone: "warning", label: "Follow-up call due" });
    expect(later[0]).toMatchObject({ key: "follow-up", tone: "info" });
  });

  it("pending return and exchange requests, and unreconciled partial deliveries", () => {
    expect(orderAttentionItems({ ...base, returnRequests: [{ status: "PENDING", type: "EXCHANGE" }] }, fmt)[0]!.label).toBe("Exchange request awaiting review");
    expect(orderAttentionItems({ ...base, status: "PARTIALLY_DELIVERED" }, fmt)[0]!.key).toBe("partial");
  });
});

describe("primaryOrderAction (Blueprint V2 K6)", () => {
  const f = (status: OrderAttentionFacts["status"], extra: Partial<OrderAttentionFacts> = {}) => ({ ...base, status, ...extra });
  it("follows the fulfilment table", () => {
    expect(primaryOrderAction(f("PENDING"), { courierAvailable: true })).toMatchObject({ kind: "transition", to: "CONFIRMED", label: "Confirm order" });
    expect(primaryOrderAction(f("CONFIRMED"), { courierAvailable: true })).toMatchObject({ kind: "book_courier" });
    expect(primaryOrderAction(f("PROCESSING"), { courierAvailable: false })).toMatchObject({ kind: "transition", to: "PACKED", label: "Mark packed" });
    expect(primaryOrderAction(f("PACKED"), { courierAvailable: true })).toMatchObject({ kind: "transition", to: "SHIPPED", label: "Mark shipped" });
    expect(primaryOrderAction(f("SHIPPED"), { courierAvailable: true })).toBeNull();
    expect(primaryOrderAction(f("PARTIALLY_DELIVERED"), { courierAvailable: true })).toMatchObject({ kind: "reconcile" });
  });
  it("a booked order is packed next, not booked again", () => {
    expect(primaryOrderAction(f("CONFIRMED", { courierConsignmentId: "C1" }), { courierAvailable: true })).toMatchObject({ kind: "transition", to: "PACKED" });
  });
  it("money owed back is the action when nothing else is", () => {
    expect(primaryOrderAction(f("CANCELLED", { payment: { refundDue: 500, refundPending: 0 } }), { courierAvailable: true })).toMatchObject({ kind: "record_refund" });
    expect(primaryOrderAction(f("DELIVERED"), { courierAvailable: true })).toBeNull();
  });
});

describe("orderWaitingFor", () => {
  const order = { status: "SHIPPED" as const, courierConsignmentId: "C1", courierSyncError: null, holdUntil: null };
  it("says a booked parcel on its way waits for the courier", () => {
    expect(orderWaitingFor(order)).toBe("Waiting for the courier to deliver it.");
  });
  it("says who sets Delivered when no courier will report it", () => {
    expect(orderWaitingFor({ ...order, courierConsignmentId: null })).toBe("When the customer has it, set Delivered in Change status.");
  });
  it("points a lost booking at the place that links it", () => {
    expect(orderWaitingFor({ ...order, status: "CONFIRMED", courierConsignmentId: null, courierSyncError: "Booking outcome unknown: timeout" })).toBe("The courier booking may be lost. Link it in Delivery & courier.");
  });
  it("is quiet when there is a next step, a hold, or nothing left", () => {
    expect(orderWaitingFor({ ...order, status: "PENDING", courierConsignmentId: null })).toBeNull();
    expect(orderWaitingFor({ ...order, status: "CONFIRMED", courierConsignmentId: null, courierSyncError: "Booking outcome unknown", holdUntil: "2027-01-05T00:00:00Z" })).toBeNull();
    expect(orderWaitingFor({ ...order, status: "DELIVERED" })).toBeNull();
  });
});
