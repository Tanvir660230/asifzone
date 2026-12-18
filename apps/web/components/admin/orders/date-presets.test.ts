import { describe, expect, it } from "vitest";
import { DATE_PRESETS, activeDatePreset, datePresetRange } from "./date-presets";

describe("order date presets", () => {
  const today = "2026-12-17";

  it("works out each range from the store's today", () => {
    expect(datePresetRange("today", today)).toEqual({ from: "2026-12-17", to: "2026-12-17" });
    expect(datePresetRange("yesterday", today)).toEqual({ from: "2026-12-16", to: "2026-12-16" });
    expect(datePresetRange("last7", today)).toEqual({ from: "2026-12-11", to: "2026-12-17" });
    expect(datePresetRange("thisMonth", today)).toEqual({ from: "2026-12-01", to: "2026-12-17" });
    expect(datePresetRange("lastMonth", today)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("crosses month and year ends", () => {
    expect(datePresetRange("yesterday", "2026-03-01")).toEqual({ from: "2026-02-28", to: "2026-02-28" });
    expect(datePresetRange("last7", "2027-01-03")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(datePresetRange("lastMonth", "2027-01-10")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(datePresetRange("lastMonth", "2028-03-05")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });

  it("names the preset a from/to pair matches, and nothing for a hand-picked range", () => {
    for (const p of DATE_PRESETS) expect(activeDatePreset(datePresetRange(p.id, today), today)).toBe(p.id);
    expect(activeDatePreset({ from: "2026-12-02", to: "2026-12-09" }, today)).toBeNull();
    expect(activeDatePreset({ from: "", to: "" }, today)).toBeNull();
  });
});
