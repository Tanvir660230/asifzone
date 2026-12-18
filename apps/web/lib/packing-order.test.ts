import { describe, expect, it } from "vitest";
import { groupForPacking, packingSequence, sizeRank, isSeparatorId } from "./packing-order";

const order = (id: string, items: Array<[string, string | null, string | null, number?]>) => ({
  id,
  orderNumber: `ORD-${id}`,
  items: items.map(([productName, color, size, quantity]) => ({ productNameSnapshot: productName, colorSnapshot: color, sizeSnapshot: size, quantity: quantity ?? 1 })),
});

describe("sizeRank", () => {
  it("orders letter sizes the way the shelf is, XXXL after XXL", () => {
    expect(["XXXL", "M", "XL", "L", "XXL"].sort((a, b) => sizeRank(a) - sizeRank(b))).toEqual(["M", "L", "XL", "XXL", "XXXL"]);
    expect(sizeRank("3XL")).toBe(sizeRank("XXXL"));
    expect(sizeRank("2xl")).toBe(sizeRank("XXL"));
  });
});

describe("groupForPacking", () => {
  it("groups one-item orders by product, colour, size; mixed orders last", () => {
    const groups = groupForPacking([
      order("a", [["Sleeveless", "Black", "XL"]]),
      order("b", [["Sleeveless", "Black", "L"]]),
      order("c", [["Full Sleeve", "Coffee", "M"], ["Sleeveless", "Black", "L"]]),
      order("d", [["Sleeveless", "Black", "L", 2]]),
      order("e", [["Full Sleeve", "Black", "XXL"]]),
    ]);
    expect(groups.map((g) => [g.title, g.orderIds])).toEqual([
      ["Full Sleeve · Black · XXL", ["e"]],
      ["Sleeveless · Black · L", ["b", "d"]],
      ["Sleeveless · Black · XL", ["a"]],
      ["Mixed orders", ["c"]],
    ]);
    expect(groups[1]).toMatchObject({ units: 3, mixed: false });
    expect(groups[3]).toMatchObject({ units: 2, mixed: true });
  });

  it("keeps the incoming order inside a group, and an order with no items counts as mixed", () => {
    const groups = groupForPacking([order("z", [["Jacket", "Olive", "M"]]), order("y", []), order("x", [["Jacket", "Olive", "M"]])]);
    expect(groups[0]!.orderIds).toEqual(["z", "x"]);
    expect(groups.at(-1)!.orderIds).toEqual(["y"]);
  });
});

describe("packingSequence", () => {
  const groups = groupForPacking([order("a", [["P", "Black", "L"]]), order("b", [["P", "Black", "L"]]), order("c", [["P", "Black", "XL"]])]);

  it("puts a separator before each group and repeats each order's copies", () => {
    const seq = packingSequence(groups, { copies: 2, separators: true });
    expect(seq.map((id) => (isSeparatorId(id) ? "|" : id))).toEqual(["|", "a", "a", "b", "b", "|", "c", "c"]);
  });

  it("leaves separators out when off", () => {
    expect(packingSequence(groups, { copies: 1, separators: false })).toEqual(["a", "b", "c"]);
  });
});
