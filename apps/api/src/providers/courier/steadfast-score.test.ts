import { describe, expect, it } from "vitest";
import { parseSteadfastScore } from "./steadfast";

describe("parseSteadfastScore", () => {
  it("uses the exact counts when Steadfast sends them", () => {
    const s = parseSteadfastScore({ delivered_count: 20, cancelled_count: 2, volume_range: "20+", delivery_ratio: 91 } as never);
    expect(s).toMatchObject({ totalParcels: 22, successRate: 91, deliveredCount: 20, cancelledCount: 2 });
  });
  it("zero counts beside a real history fall back to the volume range, never 'no history'", () => {
    const s = parseSteadfastScore({ delivered_count: 0, cancelled_count: 0, volume_range: "25+", delivery_ratio: 96 } as never);
    expect(s).toMatchObject({ totalParcels: 25, volumeRange: "25+", successRate: 96 });
  });
  it("no parcels at all is a new buyer", () => {
    const s = parseSteadfastScore({ delivered_count: 0, cancelled_count: 0, volume_range: null, delivery_ratio: 0 } as never);
    expect(s).toMatchObject({ totalParcels: 0, successRate: null });
  });
});
