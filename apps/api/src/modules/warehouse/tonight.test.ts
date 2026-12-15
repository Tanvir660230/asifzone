import { describe, expect, it } from "vitest";
import { nightStart } from "./tonight.service";

describe("nightStart — a work night runs noon to noon, store time", () => {
  const tz = "Asia/Dhaka"; // UTC+6
  it("in the evening it is today's noon", () => {
    expect(nightStart(new Date("2026-12-13T15:38:00Z"), tz).toISOString()).toBe("2026-12-13T06:00:00.000Z");
  });
  it("after midnight it is still yesterday's noon — packing at 1 am is the same night", () => {
    expect(nightStart(new Date("2026-12-13T19:28:00Z"), tz).toISOString()).toBe("2026-12-13T06:00:00.000Z");
  });
  it("from noon a new night starts", () => {
    expect(nightStart(new Date("2026-12-14T06:00:00Z"), tz).toISOString()).toBe("2026-12-14T06:00:00.000Z");
    expect(nightStart(new Date("2026-12-14T05:59:00Z"), tz).toISOString()).toBe("2026-12-13T06:00:00.000Z");
  });
});
