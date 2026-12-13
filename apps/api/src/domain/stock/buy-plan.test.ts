import { describe, it, expect } from "vitest";
import { addDays } from "@clothing-brand/shared";
import { adsFactorOf, allocatePieces, demandOf, expectedOut, learnedLeadDays, outOfStockDays, planQuantity, shrink, sizeCurve, stageRates } from "./buy-plan";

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
  it("learns, by stage, how many pieces are cancelled before sending and how many sent come back", () => {
    expect(stageRates({ ordered: 100, cancelled: 20, shipped: 80, returned: 8 })).toEqual({ cancel: 0.2, ret: 0.1 });
    // too few to tell → 0, not a guess
    expect(stageRates({ ordered: 10, cancelled: 5, shipped: 5, returned: 5 })).toEqual({ cancel: 0, ret: 0 });
    expect(stageRates({ ordered: 100, cancelled: 95, shipped: 40, returned: 0 }).cancel).toBe(0.7);
  });
  it("a size with few orders stays near the shop's rate; one with many follows its own", () => {
    const shop = { cancel: 0.2, ret: 0.1 };
    expect(shrink(undefined, shop)).toEqual(shop);
    const few = shrink({ ordered: 2, cancelled: 2, shipped: 0, returned: 0 }, shop);
    expect(few.cancel).toBeLessThan(0.35);
    const many = shrink({ ordered: 200, cancelled: 100, shipped: 100, returned: 30 }, shop);
    expect(many.cancel).toBeGreaterThan(0.45);
    expect(many.ret).toBeGreaterThan(0.25);
  });
  it("an order not sent yet counts at what survives cancelling and returning; one on its way only returning", () => {
    const r = { cancel: 0.2, ret: 0.1 };
    expect(expectedOut({ settled: 2, waiting: 10, sent: 0 }, r)).toBeCloseTo(2 + 10 * 0.8 * 0.9);
    expect(expectedOut({ settled: 0, waiting: 0, sent: 10 }, r)).toBeCloseTo(9);
    expect(expectedOut({ settled: -1, waiting: 0, sent: 0 }, r)).toBe(0);
  });
  it("rounds to the nearest piece, and never rounds away what is owed", () => {
    // with stock on the shelf: 0.8 a day for 2 days − 1 free = 0.6 → 1; 0.7 a day = 0.4 → 0
    expect(planQuantity({ perDay: 0.8, sd: 0, leadDays: 1, coverDays: 1, free: 1, owed: 0 })).toBe(1);
    expect(planQuantity({ perDay: 0.7, sd: 0, leadDays: 1, coverDays: 1, free: 1, owed: 0 })).toBe(0);
    // owed 3 with none left and 0.4 more expected: all 3 owed plus one for what still sells
    expect(planQuantity({ perDay: 0.2, sd: 0, leadDays: 1, coverDays: 1, free: 0, owed: 3 })).toBe(4);
    expect(planQuantity({ perDay: 0, sd: 0, leadDays: 1, coverDays: 1, free: 0, owed: 3 })).toBe(3);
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

describe("review fixes (Tahafi 2026-12-14)", () => {
  it("a recent day not synced yet does not read as ads cut", () => {
    const today = "2026-12-14";
    const steady = new Map(Array.from({ length: 30 }, (_, k) => [addDays(today, -(k + 1)), 1000] as [string, number]));
    steady.delete(addDays(today, -1));
    expect(adsFactorOf(steady, today, 14)).toMatchObject({ factor: 1, note: null });
  });
  it("days left out keep their real age: an old selling spell is not this week's pace", () => {
    // sold 3 a day 50–56 days ago, nothing kept since: by position it would look like 3 a day now
    const byPosition = demandOf(Array(7).fill(3), 14);
    const byAge = demandOf(Array(7).fill(3), 14, [56, 55, 54, 53, 52, 51, 50]);
    expect(byPosition.perDay).toBe(3);
    expect(byAge.perDay).toBe(3); // the pace of those days is the same…
    // …but mixed with a recent quiet day, the old spell weighs far less than if it were recent
    const mixedAge = demandOf([3, 3, 0], 14, [50, 49, 0]);
    const mixedPos = demandOf([3, 3, 0], 14);
    expect(mixedAge.perDay).toBeLessThan(mixedPos.perDay);
  });
  it("a slow seller with none left is still bought; one with stock is rounded to the nearest piece", () => {
    expect(planQuantity({ perDay: 0.03, sd: 0, leadDays: 1, coverDays: 3, free: 0, owed: 0 })).toBe(1);
    expect(planQuantity({ perDay: 0.03, sd: 0, leadDays: 1, coverDays: 3, free: 1, owed: 0 })).toBe(0);
  });
});
