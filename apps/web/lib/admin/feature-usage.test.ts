import { describe, expect, it } from "vitest";
import { usageForFlag, usageLine } from "./feature-usage";
import { FEATURE_FLAGS } from "@clothing-brand/shared";

describe("module usage for Settings › Admin features", () => {
  it("adds up the opens of every page tagged with the module", () => {
    const pages = [
      { nodeId: "marketing.coupons", opens: 3, people: 1, lastAt: null },
      { nodeId: "create.coupon", opens: 2, people: 2, lastAt: null },
      { nodeId: "marketing.flash-sales", opens: 9, people: 1, lastAt: null },
    ];
    expect(usageForFlag("coupons", pages).opens).toBe(3);
    expect(usageForFlag("flash-sales", pages)).toEqual({ opens: 9, people: 1 });
    expect(usageForFlag("payroll", pages)).toEqual({ opens: 0, people: 0 });
  });
  it("says it plainly", () => {
    expect(usageLine(0, 30)).toBe("Not opened in the last 30 days");
    expect(usageLine(1, 30)).toBe("Opened 1 time in the last 30 days");
    expect(usageLine(12, 30)).toBe("Opened 12 times in the last 30 days");
  });
});

describe("switch wording (Settings › Admin features)", () => {
  it("every label and description reads as one clean sentence", () => {
    for (const [flag, f] of Object.entries(FEATURE_FLAGS)) {
      expect(f.label.trim(), flag).toBe(f.label);
      expect(f.description, flag).toMatch(/[^.]\.$|\)$/);
      expect(f.description, flag).not.toMatch(/\.\./);
    }
  });
});
