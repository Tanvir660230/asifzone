import { describe, expect, it } from "vitest";
import { coverClaims, readinessState, type ShelfClaim } from "./print-readiness";

const day = (d: number) => new Date(Date.UTC(2026, 11, d, 6));
const claim = (over: Partial<ShelfClaim> & Pick<ShelfClaim, "orderItemId">): ShelfClaim => ({
  orderId: over.orderItemId,
  variantId: "v1",
  units: 1,
  printed: false,
  status: "CONFIRMED",
  placedAt: day(1),
  ...over,
});

describe("coverClaims — who gets the pieces on the shelf", () => {
  it("gives the shelf to the oldest confirmed order first", () => {
    const have = coverClaims(new Map([["v1", 1]]), [claim({ orderItemId: "new", placedAt: day(3) }), claim({ orderItemId: "old", placedAt: day(1) })]);
    expect(have.get("old")).toBe(1);
    expect(have.get("new")).toBe(0);
  });

  it("an order whose label is already printed keeps its piece ahead of older ones", () => {
    const have = coverClaims(new Map([["v1", 1]]), [claim({ orderItemId: "old", placedAt: day(1) }), claim({ orderItemId: "printed", placedAt: day(5), printed: true })]);
    expect(have.get("printed")).toBe(1);
    expect(have.get("old")).toBe(0);
  });

  it("being prepared comes before confirmed, and a pending order never takes a confirmed order's piece", () => {
    const have = coverClaims(new Map([["v1", 2]]), [
      claim({ orderItemId: "pending", status: "PENDING", placedAt: day(1) }),
      claim({ orderItemId: "confirmed", status: "CONFIRMED", placedAt: day(2) }),
      claim({ orderItemId: "processing", status: "PROCESSING", placedAt: day(4) }),
    ]);
    expect(have.get("processing")).toBe(1);
    expect(have.get("confirmed")).toBe(1);
    expect(have.get("pending")).toBe(0);
  });

  it("splits a line the shelf only partly covers, and keeps variants apart", () => {
    const have = coverClaims(new Map([["v1", 3], ["v2", 0]]), [
      claim({ orderItemId: "a", units: 2, placedAt: day(1) }),
      claim({ orderItemId: "b", units: 2, placedAt: day(2) }),
      claim({ orderItemId: "c", variantId: "v2", units: 1 }),
    ]);
    expect([have.get("a"), have.get("b"), have.get("c")]).toEqual([2, 1, 0]);
  });

  it("an unknown variant or a negative shelf counts as nothing on the shelf", () => {
    const have = coverClaims(new Map([["v1", -4]]), [claim({ orderItemId: "a" }), claim({ orderItemId: "b", variantId: "gone" })]);
    expect([have.get("a"), have.get("b")]).toEqual([0, 0]);
  });
});

describe("readinessState", () => {
  const now = day(10);
  it("ready only when confirmed, not held and nothing missing", () => {
    expect(readinessState({ status: "CONFIRMED", holdUntil: null, missing: 0 }, now)).toBe("READY");
    expect(readinessState({ status: "PROCESSING", holdUntil: day(9), missing: 0 }, now)).toBe("READY");
    expect(readinessState({ status: "CONFIRMED", holdUntil: null, missing: 1 }, now)).toBe("SHORT");
  });
  it("a hold still running, then an unconfirmed order, is checked before stock", () => {
    expect(readinessState({ status: "CONFIRMED", holdUntil: day(11), missing: 1 }, now)).toBe("HELD");
    expect(readinessState({ status: "PENDING", holdUntil: null, missing: 1 }, now)).toBe("UNCONFIRMED");
  });
  it("an order already packed or sent has its pieces in the bag — a reprint is always ready", () => {
    expect(readinessState({ status: "PACKED", holdUntil: null, missing: 0 }, now)).toBe("READY");
    expect(readinessState({ status: "SHIPPED", holdUntil: null, missing: 0 }, now)).toBe("READY");
  });
});
