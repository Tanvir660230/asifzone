import { describe, expect, it } from "vitest";
import type { OrderPrintReadiness } from "@clothing-brand/shared";
import { firstSelection, groupByReadiness, notReadyIn } from "./print-readiness";

const r = (state: OrderPrintReadiness["state"]): OrderPrintReadiness => ({ state, missing: [] });
const map = { a: r("READY"), b: r("SHORT"), c: r("UNCONFIRMED"), d: r("HELD"), e: r("READY") };

describe("groupByReadiness", () => {
  it("keeps the page's order inside each group; an order the check didn't cover is checked first", () => {
    expect(groupByReadiness(["e", "b", "a", "c", "x", "d"], map)).toEqual({ ready: ["e", "a"], waiting: ["b"], check: ["c", "x", "d"] });
  });
});

describe("firstSelection", () => {
  it("starts on the ready orders", () => {
    expect(firstSelection(["a", "b", "e"], { status: "success", orders: map })).toEqual(["a", "e"]);
  });
  it("selects nothing when none is ready, so nothing prints by accident", () => {
    expect(firstSelection(["b", "c"], { status: "success", orders: map })).toEqual([]);
  });
  it("falls back to every order when the check failed — the page works as before", () => {
    expect(firstSelection(["a", "b"], { status: "error" })).toEqual(["a", "b"]);
  });
  it("waits while the check is loading", () => {
    expect(firstSelection(["a"], { status: "pending" })).toBeNull();
  });
});

describe("notReadyIn", () => {
  it("lists the selected orders that are not ready, in the page's order", () => {
    expect(notReadyIn(["a", "b", "c", "e"], new Set(["c", "a", "b"]), map)).toEqual(["b", "c"]);
  });
  it("is empty when the check is not known", () => {
    expect(notReadyIn(["a", "b"], new Set(["b"]), undefined)).toEqual([]);
  });
});
