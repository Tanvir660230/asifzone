import { describe, expect, it } from "vitest";
import { summariseBills } from "./bills-summary";

describe("summariseBills", () => {
  it("counts only the overdue part of a partly late supplier balance", () => {
    expect(summariseBills([{ amount: 142820, late: true, overdue: 42820 }, { amount: 8600 }])).toEqual({ total: 151420, late: 42820 });
  });

  it("counts a late bill without a split in full, and a bill not late not at all", () => {
    expect(summariseBills([{ amount: 15500, late: true }, { amount: 1200 }])).toEqual({ total: 16700, late: 15500 });
  });

  it("never counts more late than is owed", () => {
    expect(summariseBills([{ amount: 500, late: true, overdue: 900 }, { amount: 300, overdue: -50 }])).toEqual({ total: 800, late: 500 });
  });

  it("is zero for nothing owed", () => {
    expect(summariseBills([])).toEqual({ total: 0, late: 0 });
  });
});
