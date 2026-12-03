import { describe, it, expect } from "vitest";
import { allocatePieces, demandOf, learnedLeadDays, planQuantity, sizeCurve } from "./buy-plan";

// Stock page phase 4 (owner 2026-12-02): the buy list learns from the shop's own sales and suppliers, on every store.

describe("demandOf", () => {
  it("averages units out per day, recent days weighing more", () => {
    // 28 days at 1/day then 7 days at 3/day: recent pace pulls the average above the plain mean (1.4)
    const daily = [...Array(28).fill(1), ...Array(7).fill(3)];
    const d = demandOf(daily, 14);
    expect(d.perDay).toBeGreaterThan(1.4);
    expect(d.perDay).toBeLessThan(3);
    expect(d.sd).toBeGreaterThan(0);
  });
  it("a steady seller has no swing; no sales → 0", () => {
    expect(demandOf(Array(30).fill(2), 14)).toMatchObject({ perDay: 2, sd: 0 });
    expect(demandOf(Array(30).fill(0), 14)).toMatchObject({ perDay: 0, sd: 0 });
    expect(demandOf([], 14)).toMatchObject({ perDay: 0, sd: 0 });
  });
});

describe("planQuantity", () => {
  it("covers the days to arrive + the days asked for, plus a margin for the swing, minus what is free, plus what is owed", () => {
    // 2 a day, arrives in 1, cover 3 → 8; no swing; 2 free → 6
    expect(planQuantity({ perDay: 2, sd: 0, leadDays: 1, coverDays: 3, free: 2, owed: 0 })).toBe(6);
    // owed 3 is bought on top
    expect(planQuantity({ perDay: 2, sd: 0, leadDays: 1, coverDays: 3, free: 0, owed: 3 })).toBe(11);
  });
  it("a jumpy seller gets a little extra", () => {
    const calm = planQuantity({ perDay: 1, sd: 0, leadDays: 2, coverDays: 3, free: 0, owed: 0 });
    const jumpy = planQuantity({ perDay: 1, sd: 2, leadDays: 2, coverDays: 3, free: 0, owed: 0 });
    expect(jumpy).toBeGreaterThan(calm);
  });
  it("never negative; enough on hand → 0", () => {
    expect(planQuantity({ perDay: 1, sd: 0, leadDays: 1, coverDays: 3, free: 50, owed: 0 })).toBe(0);
  });
});

describe("allocatePieces", () => {
  const lines = [
    { id: "owed", suggested: 9, owed: 3, daysLeft: 0 },
    { id: "fast", suggested: 6, owed: 0, daysLeft: 1 },
    { id: "slow", suggested: 4, owed: 0, daysLeft: 5 },
  ];
  it("orders waiting first, then the item that runs out soonest, a piece at a time", () => {
    const out = allocatePieces(lines, 8);
    expect(out.get("owed")).toBeGreaterThanOrEqual(3);
    expect([...out.values()].reduce((a, b) => a + b, 0)).toBe(8);
    expect(out.get("fast")! >= out.get("slow")!).toBe(true);
  });
  it("a target under what is owed still covers the orders, and says so", () => {
    const out = allocatePieces(lines, 2);
    expect(out.get("owed")).toBe(3);
  });
  it("never more than suggested in total when the target is bigger", () => {
    const out = allocatePieces(lines, 100);
    expect([...out.values()].reduce((a, b) => a + b, 0)).toBe(19);
  });
});

describe("learnedLeadDays", () => {
  it("the median days from ordering to receiving; null without history", () => {
    expect(learnedLeadDays([1, 1, 2, 5])).toBe(2);
    expect(learnedLeadDays([3])).toBe(3);
    expect(learnedLeadDays([])).toBeNull();
  });
});

describe("sizeCurve", () => {
  it("splits pieces by each size's share of the product family's sales, every size at least one when asked", () => {
    const out = sizeCurve({ M: 10, L: 25, XL: 40, XXL: 20, XXXL: 5 }, 20);
    expect(Object.values(out).reduce((a, b) => a + b, 0)).toBe(20);
    expect(out.XL).toBeGreaterThan(out.M!);
    expect(out.XXXL).toBeGreaterThanOrEqual(1);
  });
  it("no sales yet → an even split", () => {
    expect(sizeCurve({ S: 0, M: 0, L: 0 }, 6)).toEqual({ S: 2, M: 2, L: 2 });
  });
});
