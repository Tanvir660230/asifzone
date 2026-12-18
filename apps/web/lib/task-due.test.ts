import { describe, expect, it } from "vitest";
import { dueBucket, dueLabel } from "./task-due";

// The shop's day, not the viewer's clock: 00:30 in Dhaka is still the 17th in UTC.
const now = new Date("2026-12-17T18:30:00Z"); // 18 Dec, 00:30 in Dhaka
const endOfDhakaDay = (d: string) => new Date(`${d}T17:59:00Z`).toISOString(); // 23:59 Dhaka

describe("task due day in the store timezone", () => {
  it("a task due at the end of the shop's today is Today, even when UTC is still on yesterday", () => {
    expect(dueBucket(endOfDhakaDay("2026-12-18"), now, "Asia/Dhaka")).toBe("today");
    expect(dueLabel(endOfDhakaDay("2026-12-18"), now, "Asia/Dhaka")).toBe("Today");
  });
  it("yesterday is late, tomorrow is coming up", () => {
    expect(dueBucket(endOfDhakaDay("2026-12-17"), now, "Asia/Dhaka")).toBe("late");
    expect(dueLabel(endOfDhakaDay("2026-12-17"), now, "Asia/Dhaka")).toBe("Late · since yesterday");
    expect(dueBucket(endOfDhakaDay("2026-12-19"), now, "Asia/Dhaka")).toBe("soon");
    expect(dueLabel(endOfDhakaDay("2026-12-19"), now, "Asia/Dhaka")).toBe("Tomorrow");
  });
});
