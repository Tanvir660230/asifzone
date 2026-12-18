import { describe, expect, it } from "vitest";
import type { OrderPrintReadiness } from "@clothing-brand/shared";
import { firstSelection, groupByReadiness, noStockIn, notReadyIn } from "./print-readiness";

const r = (state: OrderPrintReadiness["state"]): OrderPrintReadiness => ({ state, missing: [] });
const map = { a: r("READY"), b: r("SHORT"), c: r("UNCONFIRMED"), d: r("HELD"), e: r("READY") };

describe("groupByReadiness", () => {
  it("keeps the page's order inside each group; an order the check didn't cover is checked first", () => {
    expect(groupByReadiness(["e", "b", "a", "c", "x", "d"], map)).toEqual({ ready: ["e", "a"], waiting: ["b"], check: ["c", "x", "d"] });
  });
});

describe("firstSelection", () => {
  it("starts on every confirmed order — a piece the stock doesn't show is not left out (stock is often received late)", () => {
    expect(firstSelection(["a", "b", "e"], { status: "success", orders: map })).toEqual(["a", "b", "e"]);
  });
  it("leaves out only unconfirmed, held and unchecked orders", () => {
    expect(firstSelection(["b", "c", "d", "x"], { status: "success", orders: map })).toEqual(["b"]);
    expect(firstSelection(["c", "d"], { status: "success", orders: map })).toEqual([]);
  });
  it("falls back to every order when the check failed — the page works as before", () => {
    expect(firstSelection(["a", "b"], { status: "error" })).toEqual(["a", "b"]);
  });
  it("waits while the check is loading", () => {
    expect(firstSelection(["a"], { status: "pending" })).toBeNull();
  });
});

describe("notReadyIn", () => {
  it("lists the selected orders that are not confirmed or on hold, in the page's order", () => {
    expect(notReadyIn(["a", "b", "c", "d", "e"], new Set(["d", "c", "a", "b"]), map)).toEqual(["c", "d"]);
  });
  it("is empty when the check is not known", () => {
    expect(notReadyIn(["a", "b"], new Set(["b"]), undefined)).toEqual([]);
  });
});

describe("noStockIn", () => {
  it("lists the selected orders whose piece the stock doesn't show", () => {
    expect(noStockIn(["a", "b", "c"], new Set(["a", "b", "c"]), map)).toEqual(["b"]);
    expect(noStockIn(["b"], new Set(), map)).toEqual([]);
    expect(noStockIn(["b"], new Set(["b"]), undefined)).toEqual([]);
  });
});
