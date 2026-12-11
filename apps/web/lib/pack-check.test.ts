import { describe, expect, it } from "vitest";
import type { PackItemLine } from "@clothing-brand/shared";
import { tallyPack } from "./pack-check";

const line = (variantId: string, quantity: number, codes: string[]): PackItemLine => ({ variantId, productName: "Shirt", size: "L", color: "Ash", quantity, codes });
const items = [line("a", 2, ["BC-A", "sku-a"]), line("b", 1, ["SKU-B"])];

describe("tallyPack", () => {
  it("counts barcode and SKU scans in any case and completes on the exact set", () => {
    expect(tallyPack(items, ["bc-a", "SKU-A", "sku-b"])).toEqual({ counts: { a: 2, b: 1 }, extra: [], complete: true });
  });
  it("is not complete while a piece is missing", () => {
    expect(tallyPack(items, ["BC-A"]).complete).toBe(false);
  });
  it("a piece too many or not in the order is extra", () => {
    const t = tallyPack(items, ["BC-A", "BC-A", "BC-A", "SKU-B", "ZZZ"]);
    expect(t.extra).toEqual(["BC-A", "ZZZ"]);
    expect(t.complete).toBe(false);
  });
});
