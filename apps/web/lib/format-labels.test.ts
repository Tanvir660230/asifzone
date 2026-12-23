import { describe, expect, it } from "vitest";
import { codeLabel, formatBookDate, formatBusinessDate } from "./format";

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
});
