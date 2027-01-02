import type { Order, OrderPaymentSummary } from "@clothing-brand/shared";

type Provider = OrderPaymentSummary["payments"][number]["provider"];

/** How the money came, as the customer knows it. Money staff wrote down has only its note, which they choose to print. */
const HOW: Record<Provider, string | null> = { COD: "Cash on delivery", SSLCOMMERZ: "Online", EPS_PG: "Online", STORE_CREDIT: "Store balance", MANUAL: null };
/** Nothing more is owed on these, so "still to pay" would only confuse. */
const CLOSED: readonly string[] = ["CANCELLED", "RETURNED", "REFUNDED"];

export type PaymentReceipt =
  | {
      state: "ok";
      amount: number;
      settledAt: string;
      how: string | null;
      note: string | null;
      /** A refused parcel's courier cost: not money for the order. */
      returnCharge: boolean;
      balance: { total: number; received: number; givenBack: number; due: number } | null;
    }
  | { state: "cancelled" }
  | { state: "gone" };

/** One payment's receipt. Every figure is the payment ledger's own (docs/PAYMENT_LEDGER.md): the balance is today's, not
 * the day's the money came. */
export function paymentReceipt(order: Pick<Order, "status" | "payment">, paymentId: string): PaymentReceipt {
  const ledger = order.payment;
  const p = ledger?.payments.find((x) => x.id === paymentId);
  if (p?.status === "VOIDED") return { state: "cancelled" };
  if (!ledger || !p || p.status !== "SUCCEEDED" || p.amount <= 0) return { state: "gone" };
  const returnCharge = p.purpose === "RETURN_CHARGE";
  return {
    state: "ok",
    amount: p.amount,
    settledAt: p.settledAt,
    how: HOW[p.provider],
    note: p.note,
    returnCharge,
    balance: returnCharge || CLOSED.includes(order.status) ? null : { total: ledger.total, received: ledger.paid, givenBack: ledger.refunded + ledger.credited, due: ledger.amountDue },
  };
}
