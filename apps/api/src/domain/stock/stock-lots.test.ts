import { describe, it, expect } from "vitest";
import { lotsLeft } from "./stock-lots.service";

// Expiry lots (phase 6): what is left of each lot, assuming the earliest-expiring were sold first.
describe("lotsLeft (FEFO)", () => {
  const lots = [
    { id: "jan", quantity: 10, expiresOn: "2027-01-15" },
    { id: "mar", quantity: 10, expiresOn: "2027-03-01" },
  ];
  it("what is on the shelf sits in the latest-expiring lot first", () => {
    expect(lotsLeft(lots, 12).map((l) => [l.id, l.left])).toEqual([["jan", 2], ["mar", 10]]);
    expect(lotsLeft(lots, 7).map((l) => [l.id, l.left])).toEqual([["jan", 0], ["mar", 7]]);
  });
  it("no stock → nothing left in any lot; more stock than lots → lots full", () => {
    expect(lotsLeft(lots, 0).every((l) => l.left === 0)).toBe(true);
    expect(lotsLeft(lots, -3).every((l) => l.left === 0)).toBe(true);
    expect(lotsLeft(lots, 50).map((l) => l.left)).toEqual([10, 10]);
  });
});
