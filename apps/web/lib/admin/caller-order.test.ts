import { describe, expect, it } from "vitest";
import type { CallerCard } from "@clothing-brand/shared";
import { callerOrderToOpen } from "./caller-order";

const order = (id: string) => ({ id }) as CallerCard["openOrders"][number];
const card = (reasonOrderId: string | null, open: string[]) => ({ reason: { kind: "CONFIRM" as const, orderId: reasonOrderId }, openOrders: open.map(order) });

describe("callerOrderToOpen", () => {
  it("opens the order waiting for its confirmation call", () => {
    expect(callerOrderToOpen(card("b", ["a", "b"]))).toBe("b");
  });
  it("opens the only open order when the reason names none", () => {
    expect(callerOrderToOpen(card(null, ["a"]))).toBe("a");
  });
  it("opens nothing when it could be several, or for a stranger", () => {
    expect(callerOrderToOpen(card(null, ["a", "b"]))).toBeNull();
    expect(callerOrderToOpen(card("gone", ["a", "b"]))).toBeNull();
    expect(callerOrderToOpen(card(null, []))).toBeNull();
    expect(callerOrderToOpen(null)).toBeNull();
  });
});
