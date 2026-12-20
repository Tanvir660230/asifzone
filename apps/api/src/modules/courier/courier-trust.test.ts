import { describe, expect, it } from "vitest";
import { courierTrust, parseFraudCategories } from "@clothing-brand/shared";

const score = (o: Partial<Parameters<typeof courierTrust>[0]["score"] & object> = {}) => ({
  successRate: 93, totalParcels: 15, successParcels: 14, cancelledParcels: 1, fraudReports: 0, doubtfulReports: false, fraudCategories: [], ...o,
});

describe("courier trust (the Courier record card, 2026-12-08)", () => {
  it("a good cross-shop record is Safe: send", () => {
    const t = courierTrust({ score: score() });
    expect(t).toMatchObject({ level: "SAFE", advice: "send", lowData: false, courier: { delivered: 14, returned: 1, parcels: 15, exact: true } });
    expect(t.pct).toBeGreaterThanOrEqual(80);
    expect(t.reasons[0]).toBe("14 of 15 Steadfast parcels delivered, across all shops");
  });

  it("one returned parcel is not 0%: little history leans on the usual rate", () => {
    const t = courierTrust({ score: score({ successRate: 0, totalParcels: 1, successParcels: 0, cancelledParcels: 1 }) });
    expect(t.pct).toBeGreaterThan(50);
    expect(t.lowData).toBe(true);
    expect(t.reasons.at(-1)).toMatch(/Little history/);
  });

  it("many returns are Risky: ask the delivery charge in advance", () => {
    expect(courierTrust({ score: score({ successRate: 40, totalParcels: 10, successParcels: 4, cancelledParcels: 6 }) })).toMatchObject({ level: "RISKY", advice: "advance" });
  });

  it("refusals here count more than elsewhere", () => {
    expect(courierTrust({ score: score(), history: { delivered: 0, refused: 2 } }).level).toBe("RISKY");
    expect(courierTrust({ score: score(), history: { delivered: 0, refused: 1 } }).level).toBe("WATCH");
  });

  it("delivered here before lifts a middling record to Safe", () => {
    const mid = score({ successRate: 75, totalParcels: 8, successParcels: 6, cancelledParcels: 2 });
    expect(courierTrust({ score: mid }).level).toBe("WATCH");
    expect(courierTrust({ score: mid, history: { delivered: 2, refused: 0 } }).level).toBe("SAFE");
  });

  it("reports lift Safe to Watch, but not when Steadfast calls them doubtful; they never make Risky alone", () => {
    expect(courierTrust({ score: score({ fraudReports: 2 }) }).level).toBe("WATCH");
    expect(courierTrust({ score: score({ fraudReports: 2, doubtfulReports: true }) }).level).toBe("SAFE");
    expect(courierTrust({ score: score({ fraudReports: 9 }) }).level).not.toBe("RISKY");
  });

  it("no history is a new buyer; no check is Not checked", () => {
    expect(courierTrust({ score: score({ successRate: null, totalParcels: 0, successParcels: null, cancelledParcels: null }) })).toMatchObject({ level: "NEW", advice: "call", pct: null });
    expect(courierTrust({ score: null })).toMatchObject({ level: "UNCHECKED", advice: "check" });
  });

  it("without exact counts they are estimated from the rate and said so", () => {
    const t = courierTrust({ score: score({ successRate: 96, totalParcels: 25, successParcels: null, cancelledParcels: null }) });
    expect(t.courier).toEqual({ delivered: 24, returned: 1, parcels: 25, exact: false });
    expect(t.reasons[0]).toMatch(/^About 24 of 25/);
  });
});

describe("report categories in any shape", () => {
  it("reads strings, objects and a map; drops unnamed ones", () => {
    expect(parseFraudCategories(["Fake order", ""])).toEqual([{ name: "Fake order", count: null }]);
    expect(parseFraudCategories([{ category: "Refused", total: "3" }, { count: 1 }])).toEqual([{ name: "Refused", count: 3 }]);
    expect(parseFraudCategories({ "Fake order": 2 })).toEqual([{ name: "Fake order", count: 2 }]);
    expect(parseFraudCategories(null)).toEqual([]);
  });
});

describe("other couriers' record beside Steadfast's (2026-12-20)", () => {
  const others = [{ name: "Pathao", delivered: 0, returned: 3 }, { name: "Paperfly", delivered: 1, returned: 0 }];

  it("returns with other couriers pull a clean Steadfast record down", () => {
    const alone = courierTrust({ score: score({ successRate: 100, totalParcels: 1, successParcels: 1, cancelledParcels: 0 }) });
    const withOthers = courierTrust({ score: score({ successRate: 100, totalParcels: 1, successParcels: 1, cancelledParcels: 0, otherCouriers: others }) });
    expect(withOthers.pct!).toBeLessThan(alone.pct!);
    expect(withOthers.level).not.toBe("SAFE");
    expect(withOthers.others).toEqual({ delivered: 1, returned: 3, parcels: 4, couriers: others });
    expect(withOthers.reasons).toContain("Other couriers: 1 of 4 parcels delivered (Pathao 0 of 3, Paperfly 1 of 1)");
  });

  it("a buyer new to Steadfast but known elsewhere is not New", () => {
    const t = courierTrust({ score: score({ successRate: null, totalParcels: 0, successParcels: null, cancelledParcels: null, otherCouriers: [{ name: "Pathao", delivered: 9, returned: 1 }] }) });
    expect(t.level).toBe("SAFE");
    expect(t.lowData).toBe(false);
  });

  it("no answer from the other couriers changes nothing", () => {
    const base = courierTrust({ score: score() });
    expect(courierTrust({ score: score({ otherCouriers: [] }) })).toEqual(base);
    expect(courierTrust({ score: score({ otherCouriers: null }) })).toEqual(base);
  });
});
