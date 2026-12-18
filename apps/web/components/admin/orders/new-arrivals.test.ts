import { describe, expect, it } from "vitest";
import { countArrivals } from "./new-arrivals";

const at = (iso: string) => ({ createdAt: iso });

describe("countArrivals", () => {
  it("counts only orders placed after the hold began", () => {
    expect(countArrivals("2026-12-17T10:00:00Z", [at("2026-12-17T10:05:00Z"), at("2026-12-17T10:00:00Z"), at("2026-12-17T09:00:00Z")])).toBe(1);
  });
  it("still counts an arrival when another order left the view (totals would net to 0)", () => {
    expect(countArrivals("2026-12-17T10:00:00Z", [at("2026-12-17T10:01:00Z")])).toBe(1);
  });
  it("is 0 before a baseline exists", () => {
    expect(countArrivals(null, [at("2026-12-17T10:01:00Z")])).toBe(0);
  });
});
