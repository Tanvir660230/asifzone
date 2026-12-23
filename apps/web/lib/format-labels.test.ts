import { describe, expect, it } from "vitest";
import { codeLabel, formatBookDate, formatBusinessDate, formatMonthSpan, countLabel } from "./format";

// 2026-12-24 page audit: the console shows dates day-first everywhere and never prints a raw server code.
describe("labels a person reads", () => {
  it("writes a server code as words", () => {
    expect(codeLabel("PARTIAL_RETURN")).toBe("Partial return");
    expect(codeLabel("SUCCEEDED")).toBe("Succeeded");
    expect(codeLabel("")).toBe("");
  });

  it("formats a books date day-first and shows a dash for none", () => {
    expect(formatBookDate("2026-12-17")).toBe("17 Dec 2026");
    expect(formatBookDate("2026-12-17T18:30:00.000Z")).toBe("17 Dec 2026");
    expect(formatBookDate(null)).toBe("—");
    expect(formatBookDate(undefined)).toBe("—");
  });

  it("formats a business date day-first, never shifted a day", () => {
    expect(formatBusinessDate("2026-09-30")).toMatch(/^30 Sept?$/);
    expect(formatBusinessDate("2026-12-24", { weekday: "short", month: "short", day: "numeric" })).toBe("Thu 24 Dec");
  });

  it("writes a span of month keys as words", () => {
    expect(formatMonthSpan("2026-09 to 2026-11")).toMatch(/^Sept? – Nov 2026$/);
    expect(formatMonthSpan("2025-11 to 2026-01")).toBe("Nov 2025 – Jan 2026");
    expect(formatMonthSpan("2026-11 to 2026-11")).toBe("Nov 2026");
    expect(formatMonthSpan("last quarter")).toBe("last quarter");
  });

  it("counts with the right word, never word(s)", () => {
    expect(countLabel(1, "order")).toBe("1 order");
    expect(countLabel(0, "order")).toBe("0 orders");
    expect(countLabel(3, "campaign day")).toBe("3 campaign days");
  });
});
