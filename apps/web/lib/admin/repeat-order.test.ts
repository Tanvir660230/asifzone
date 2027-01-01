import { describe, expect, it } from "vitest";
import type { OrderItem } from "@clothing-brand/shared";
import { repeatOrderLines } from "./repeat-order";

const item = (o: Partial<OrderItem> & { max?: number | null }) => {
  const { max = 10, ...rest } = o;
  return {
    variantId: "v1", productNameSnapshot: "Old name", sizeSnapshot: "L", colorSnapshot: "Black", quantity: 1,
    live: max === null ? null : { productId: "p1", productSlug: "p", productName: "Jacket", imageUrl: null, price: 900, maxStock: max },
    ...rest,
  } as OrderItem;
};

describe("same items again", () => {
  it("brings the lines back under today's product name", () => {
    expect(repeatOrderLines([item({ quantity: 2 })])).toEqual({ lines: [{ variantId: "v1", productId: "p1", productName: "Jacket", size: "L", color: "Black", maxQuantity: 10, quantity: 2 }], missing: [] });
  });
  it("adds up the same size ordered on two lines", () => {
    expect(repeatOrderLines([item({ quantity: 2 }), item({ quantity: 1 })]).lines).toMatchObject([{ quantity: 3 }]);
  });
  it("leaves out what is gone, takes what is left, and says so", () => {
    const { lines, missing } = repeatOrderLines([item({ quantity: 3, max: 1 }), item({ variantId: "v2", max: 0 }), item({ variantId: "v3", max: null, sizeSnapshot: "" })]);
    expect(lines).toMatchObject([{ variantId: "v1", quantity: 1 }]);
    expect(missing).toEqual(["only 1 of Jacket (L, Black) left", "Jacket (L, Black) is out of stock", "Old name (Black) is no longer sold"]);
  });
});
