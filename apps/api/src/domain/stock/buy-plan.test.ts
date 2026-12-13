import { describe, it, expect } from "vitest";
import { addDays } from "@clothing-brand/shared";
import { adsFactorOf, allocatePieces, demandOf, expectedOut, learnedLeadDays, lossRate, outOfStockDays, planQuantity, sizeCurve } from "./buy-plan";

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

describe("smarter demand (Tahafi 2026-12-14)", () => {
  it("learns the share of ordered pieces that end cancelled or returned, only from enough orders", () => {
    expect(lossRate({ ordered: 100, lost: 28 })).toBe(0.28);
    expect(lossRate({ ordered: 10, lost: 5 })).toBeNull();
    expect(lossRate({ ordered: 100, lost: 95 })).toBe(0.7);
  });
  it("an open order counts at the share usually kept; settled ones as they are", () => {
    expect(expectedOut({ settled: 2, open: 10 }, 0.3)).toBeCloseTo(9);
    expect(expectedOut({ settled: 2, open: 10 }, null)).toBe(12);
    expect(expectedOut({ settled: -1, open: 0 }, 0.3)).toBe(0);
  });
  it("finds the days a size had nothing to sell and sold nothing", () => {
    const days = ["d1", "d2", "d3", "d4"];
    // stock now 5; d4 restock +5 (nothing before it); d2 sold its last 1
    const net = new Map([["d2", -1], ["d4", 5]]);
    const out = new Map([["d2", 1]]);
    expect([...outOfStockDays(days, net, 5, out)]).toEqual(["d4", "d3"]);
    // d4 opened at 0 but the restock came the same day and nothing sold: still empty at the start → left out
  });
  it("ads move demand by half their change against what recent sales saw, and not at all without recent data", () => {
    const today = "2026-12-14";
    const steady = new Map(Array.from({ length: 30 }, (_, k) => [addDays(today, -(k + 1)), 1000] as [string, number]));
    expect(adsFactorOf(steady, today, 14).factor).toBe(1);
    const up = new Map(steady);
    for (const k of [1, 2, 3]) up.set(addDays(today, -k), 2000);
    const f = adsFactorOf(up, today, 14).factor;
    expect(f).toBeGreaterThan(1);
    expect(f).toBeLessThanOrEqual(1.25);
    const stale = new Map([...steady].filter(([d]) => d < addDays(today, -3)));
    expect(adsFactorOf(stale, today, 14)).toMatchObject({ factor: 1, note: null });
  });
});
