import { describe, expect, it } from "vitest";
import { fittingConditions, ruleConditionFits, ruleStepFits } from "@clothing-brand/shared";
import { stockCrossings, wentLowAt } from "./stock-crossings";

// When did a size run low? Read back from today's stock over its stock history (docs/RULES.md).

const at = (min: number) => new Date(Date.UTC(2027, 0, 1, 10, min));
/** Newest first, as the history is read. */
const moves = (...list: Array<[id: string, change: number, min: number]>) => list.map(([id, change, min]) => ({ id, change, createdAt: at(min) })).reverse();

describe("when a size ran low", () => {
  it("is the movement that took it to its low point, not the sales after it", () => {
    // 10 → 6 → 5 → 3, low at 5
    expect(wentLowAt(3, moves(["a", -4, 1], ["b", -1, 2], ["c", -2, 3]), 5)?.id).toBe("b");
  });
  it("is nothing while there is enough, or when it was low all along", () => {
    expect(wentLowAt(6, moves(["a", -4, 1]), 5)).toBeNull();
    expect(wentLowAt(2, moves(["a", -1, 1], ["b", -1, 2]), 5)).toBeNull();
  });
  it("is the last time, when it was filled up in between", () => {
    // 6 → 4 (low) → 14 → 5 (low again)
    const m = moves(["a", -2, 1], ["b", 10, 2], ["c", -9, 3]);
    expect(wentLowAt(5, m, 5)?.id).toBe("c");
    expect(stockCrossings(5, m, 5).map((x) => x.id)).toEqual(["c", "a"]);
  });
  it("new stock that starts low did not run low", () => {
    expect(wentLowAt(3, moves(["opening", 3, 1]), 5)).toBeNull();
  });
  it("sold out is the same question at zero", () => {
    expect(wentLowAt(0, moves(["a", -4, 1], ["b", -3, 2]), 0)?.id).toBe("b");
    expect(wentLowAt(3, moves(["a", -4, 1]), 0)).toBeNull();
  });
});

describe("what fits which start", () => {
  it("stock and leads take their own conditions, and only a task or the bell", () => {
    expect(ruleConditionFits("STOCK_LOW", "soldOut")).toBe(true);
    expect(ruleConditionFits("STOCK_LOW", "minTotal")).toBe(false);
    expect(ruleConditionFits("LEAD_LEFT", "minTotal")).toBe(true);
    expect(ruleConditionFits("LEAD_LEFT", "risk")).toBe(false);
    expect(ruleConditionFits("PLACED", "soldOut")).toBe(false);
    for (const t of ["STOCK_LOW", "LEAD_LEFT"] as const) {
      expect(["task", "alert", "sms", "note", "hold", "tag", "assign_calls"].filter((s) => ruleStepFits(t, s))).toEqual(["task", "alert"]);
    }
    expect(fittingConditions("LEAD_LEFT", { minTotal: 2000, payment: ["COD"] })).toEqual({ minTotal: 2000 });
  });
});
