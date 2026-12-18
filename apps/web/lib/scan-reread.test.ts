import { describe, expect, it } from "vitest";
import { SAME_LABEL_MS, isSameLabelReread, recountScan } from "./scan-reread";

describe("isSameLabelReread", () => {
  it("the label's other code, read a moment later, is the same packet", () => {
    expect(isSameLabelReread({ orderId: "a", at: 1000 }, "a", 1800)).toBe(true);
  });
  it("the same order after a pause is a second packet", () => {
    expect(isSameLabelReread({ orderId: "a", at: 1000 }, "a", 1000 + SAME_LABEL_MS)).toBe(false);
  });
  it("the same order after another parcel is a second packet", () => {
    expect(isSameLabelReread({ orderId: "b", at: 1000 }, "a", 1200)).toBe(false);
  });
  it("nothing read yet is never a re-read", () => {
    expect(isSameLabelReread(null, "a", 1000)).toBe(false);
  });
});

describe("recountScan", () => {
  const batch = new Set(["a", "b"]);
  it("ticks a batch parcel the first time", () => {
    expect(recountScan(batch, new Set(), null, "a", 0)).toBe("checked");
  });
  it("flags the second packet with the same label", () => {
    expect(recountScan(batch, new Set(["a"]), { orderId: "b", at: 0 }, "a", 100)).toBe("double");
  });
  it("stays quiet on the same label read twice in a row", () => {
    expect(recountScan(batch, new Set(["a"]), { orderId: "a", at: 0 }, "a", 500)).toBe("reread");
  });
  it("leaves parcels outside the batch to the normal scan", () => {
    expect(recountScan(batch, new Set(), null, "z", 0)).toBe("not-in-batch");
  });
});
