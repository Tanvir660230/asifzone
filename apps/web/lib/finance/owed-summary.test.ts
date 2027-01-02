import { describe, expect, it } from "vitest";
import { owedFor, summariseOwed } from "./owed-summary";

const row = (amount: number) => ({ orderId: "o", orderNumber: "1", customerName: null, customerPhone: null, amount, since: "2027-01-01", days: 1, needsDecision: false });
const base = { currency: "BDT", courier: 500, gateways: 40, notBanked: 0, customers: [row(600), row(250)], withoutOrder: 90, paidAhead: [row(2245)], toCustomers: [row(120)] };

describe("owed to you", () => {
  it("adds up what should come in and keeps what goes back to customers apart", () => {
    expect(summariseOwed(base)).toEqual({ total: 1480, customers: 940, ahead: 2245, back: 120 });
  });
  it("counts a negative balance without an order as owed back, not as money coming in", () => {
    expect(summariseOwed({ ...base, courier: -10, withoutOrder: -30 })).toEqual({ total: 890, customers: 850, ahead: 2245, back: 150 });
  });
  it("says how long in plain words", () => {
    expect([0, 1, 21].map(owedFor)).toEqual(["since today", "for 1 day", "for 21 days"]);
  });
});
