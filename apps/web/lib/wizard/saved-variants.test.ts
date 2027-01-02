import { describe, expect, it } from "vitest";
import { savedVariantIds } from "./saved-variants";

// A size added in the product form and autosaved exists on the server from then on. The form has to learn its id, or the
// next save sends it as new again: refused for its own SKU, or deleted and made again under another id.
describe("savedVariantIds", () => {
  const saved = [
    { id: "v1", sku: "TEE-M" },
    { id: "v2", sku: "TEE-L" },
  ];
  it("gives the new row the id the save created, and leaves the others", () => {
    expect(savedVariantIds([{ id: "v1", sku: "TEE-M" }, { sku: " TEE-L " }], [{ id: "v1", sku: "TEE-M" }, { sku: "TEE-L" }], saved)).toEqual([{ index: 1, id: "v2" }]);
  });
  it("finds the row by its SKU when rows moved while the save ran", () => {
    expect(savedVariantIds([{ sku: "TEE-L" }, { id: "v1", sku: "TEE-M" }], [{ id: "v1", sku: "TEE-M" }, { sku: "TEE-L" }], saved)).toEqual([{ index: 0, id: "v2" }]);
  });
  it("finds the row by its place when its SKU was changed while the save ran", () => {
    expect(savedVariantIds([{ id: "v1", sku: "TEE-M" }, { sku: "TEE-XL" }], [{ id: "v1", sku: "TEE-M" }, { sku: "TEE-L" }], saved)).toEqual([{ index: 1, id: "v2" }]);
  });
  it("leaves a row added after the save was sent as new", () => {
    expect(savedVariantIds([{ id: "v1", sku: "TEE-M" }, { sku: "TEE-L" }, { sku: "" }], [{ id: "v1", sku: "TEE-M" }, { sku: "TEE-L" }], saved)).toEqual([{ index: 1, id: "v2" }]);
  });
  it("never gives one id to two rows, or an id of a row that was there before", () => {
    expect(savedVariantIds([{ id: "v1", sku: "TEE-M" }, { sku: "TEE-L" }, { sku: "TEE-L" }], [{ id: "v1", sku: "TEE-M" }, { sku: "TEE-L" }], saved)).toEqual([{ index: 1, id: "v2" }]);
    expect(savedVariantIds([{ sku: "TEE-M" }], [{ id: "v1", sku: "TEE-M" }, { sku: "TEE-L" }], saved)).toEqual([]);
  });
});
