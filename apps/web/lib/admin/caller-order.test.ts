import { describe, expect, it } from "vitest";
import type { CallerCard } from "@clothing-brand/shared";
import { callBackChoices, callerOrderToOpen, orderToConfirmAfterCall } from "./caller-order";

const order = (id: string) => ({ id }) as CallerCard["openOrders"][number];
const card = (reasonOrderId: string | null, open: string[]) => ({ reason: { kind: "CONFIRM" as const, orderId: reasonOrderId }, openOrders: open.map(order) });

describe("orderToConfirmAfterCall", () => {
  const withStatus = (id: string, status: string) => ({ id, status, orderNumber: id }) as CallerCard["openOrders"][number];
  const c = (reasonOrderId: string | null, open: CallerCard["openOrders"]) => ({ reason: { kind: "CONFIRM" as const, orderId: reasonOrderId }, openOrders: open });
  it("the order the call was placed from, while it still waits for confirmation", () => {
    expect(orderToConfirmAfterCall(c(null, [withStatus("a", "PENDING"), withStatus("b", "PENDING")]), "b")?.id).toBe("b");
  });
  it("an incoming call: the caller's order, as the drawer would open it", () => {
    expect(orderToConfirmAfterCall(c("a", [withStatus("a", "PENDING")]))?.id).toBe("a");
  });
  it("nothing once the order is past confirmation, or when it could be several", () => {
    expect(orderToConfirmAfterCall(c(null, [withStatus("a", "CONFIRMED")]), "a")).toBeNull();
    expect(orderToConfirmAfterCall(c(null, [withStatus("a", "PENDING"), withStatus("b", "PENDING")]))).toBeNull();
    expect(orderToConfirmAfterCall(null, "a")).toBeNull();
  });
});

describe("callBackChoices", () => {
  const tz = "Asia/Dhaka"; // UTC+6, no DST
  const at = (iso: string) => new Date(iso);
  it("in the afternoon: in 1 hour, in 3 hours and tomorrow at 10", () => {
    const got = callBackChoices(at("2026-12-09T08:00:00Z"), tz); // 14:00 Dhaka
    expect(got.map((c) => c.label)).toEqual(["In 1 hour", "In 3 hours", "Tomorrow 10:00"]);
    expect(got[2]!.at.toISOString()).toBe("2026-12-10T04:00:00.000Z");
  });
  it("never offers a time after 21:00", () => {
    const got = callBackChoices(at("2026-12-09T13:30:00Z"), tz); // 19:30 Dhaka
    expect(got.map((c) => c.label)).toEqual(["In 1 hour", "Tomorrow 10:00"]);
  });
  it("before 10:00 the first choice is 10:00 today", () => {
    const got = callBackChoices(at("2026-12-09T02:00:00Z"), tz); // 08:00 Dhaka
    expect(got[0]).toMatchObject({ label: "Today 10:00" });
    expect(got[0]!.at.toISOString()).toBe("2026-12-09T04:00:00.000Z");
  });
});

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
