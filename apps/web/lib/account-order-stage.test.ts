import { describe, expect, it } from "vitest";
import { isDeliveryLate, isOrderOnItsWay } from "./account";

describe("isOrderOnItsWay", () => {
  it.each(["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"] as const)("%s still has a delivery ahead", (s) => expect(isOrderOnItsWay(s)).toBe(true));
  it.each(["DELIVERED", "PARTIALLY_DELIVERED", "CANCELLED", "RETURNED", "REFUNDED"] as const)("%s does not", (s) => expect(isOrderOnItsWay(s)).toBe(false));
});

describe("isDeliveryLate", () => {
  const lastDay = new Date(2026, 11, 28, 9);
  it("the last day itself is not late", () => expect(isDeliveryLate(lastDay, new Date(2026, 11, 28, 22))).toBe(false));
  it("the day after is", () => expect(isDeliveryLate(lastDay, new Date(2026, 11, 29, 0, 1))).toBe(true));
});
