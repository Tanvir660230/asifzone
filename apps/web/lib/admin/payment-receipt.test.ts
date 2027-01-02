import { describe, expect, it } from "vitest";
import type { Order, OrderPaymentSummary } from "@clothing-brand/shared";
import { paymentReceipt } from "./payment-receipt";

type Payment = OrderPaymentSummary["payments"][number];
const payment = (more: Partial<Payment> = {}): Payment => ({ id: "p1", provider: "MANUAL", status: "SUCCEEDED", purpose: "ORDER", amount: 500, note: "bKash", backfilled: false, settledAt: "2027-01-01T06:00:00.000Z", recordedBy: null, ...more });
const order = (payments: Payment[], summary: Partial<OrderPaymentSummary> = {}, status: Order["status"] = "CONFIRMED") =>
  ({ status, payment: { total: 2370, paid: 500, refunded: 0, credited: 0, amountDue: 1870, ...summary, payments } as OrderPaymentSummary }) as Pick<Order, "status" | "payment">;

describe("paymentReceipt", () => {
  it("says what was received and what the order still needs, as the ledger has it", () => {
    expect(paymentReceipt(order([payment()]), "p1")).toMatchObject({ state: "ok", amount: 500, how: null, returnCharge: false, balance: { total: 2370, received: 500, givenBack: 0, due: 1870 } });
  });
  it("names how it came in words a customer knows", () => {
    const how = (provider: Payment["provider"]) => (paymentReceipt(order([payment({ provider })]), "p1") as { how: string | null }).how;
    expect([how("COD"), how("SSLCOMMERZ"), how("EPS_PG"), how("STORE_CREDIT"), how("MANUAL")]).toEqual(["Cash on delivery", "Online", "Online", "Store balance", null]);
  });
  it("counts money sent back and money kept as store balance together", () => {
    expect(paymentReceipt(order([payment()], { refunded: 100, credited: 50 }), "p1")).toMatchObject({ balance: { givenBack: 150 } });
  });
  it("leaves the order's balance out of a return charge, and out of a closed order", () => {
    expect(paymentReceipt(order([payment({ purpose: "RETURN_CHARGE" })]), "p1")).toMatchObject({ state: "ok", returnCharge: true, balance: null });
    for (const status of ["CANCELLED", "RETURNED", "REFUNDED"] as const) expect(paymentReceipt(order([payment()], { amountDue: 0 }, status), "p1")).toMatchObject({ balance: null });
  });
  it("gives no receipt for money that never came or was entered by mistake", () => {
    expect(paymentReceipt(order([payment({ status: "VOIDED" })]), "p1")).toEqual({ state: "cancelled" });
    expect(paymentReceipt(order([payment({ status: "FAILED" })]), "p1")).toEqual({ state: "gone" });
    expect(paymentReceipt(order([payment({ amount: 0 })]), "p1")).toEqual({ state: "gone" });
    expect(paymentReceipt(order([payment()]), "p2")).toEqual({ state: "gone" });
  });
});
