import { describe, expect, it } from "vitest";
import { buildCallbackReport, type ReportContact, type ReportRing } from "./callback-report";

const NOW = new Date("2026-12-09T12:00:00Z");
const at = (min: number) => new Date(NOW.getTime() - min * 60_000);
const ring = (phone: string, minAgo: number, dismissed = false): ReportRing => ({ phone, startedAt: at(minAgo), dismissed });
const out = (phone: string, minAgo: number, adminId = "rina", adminName = "Rina"): ReportContact => ({ phone, startedAt: at(minAgo), direction: "OUT", answered: false, adminId, adminName });
const gotThrough = (phone: string, minAgo: number): ReportContact => ({ phone, startedAt: at(minAgo), direction: "IN", answered: true, adminId: "rina", adminName: "Rina" });

describe("buildCallbackReport", () => {
  it("one case per number until someone calls it: the wait runs from the first ring to the first call back", () => {
    const r = buildCallbackReport([ring("A", 100), ring("A", 99), ring("A", 60)], [out("A", 40)], 7);
    expect(r).toMatchObject({ missed: 1, calledBack: 1, within30m: 0, medianWaitMinutes: 60, waiting: 0 });
  });

  it("a number that rings again after the call back is a new case", () => {
    const r = buildCallbackReport([ring("A", 300), ring("A", 100)], [out("A", 290), out("A", 95)], 7);
    expect(r).toMatchObject({ missed: 2, calledBack: 2, within30m: 2, medianWaitMinutes: 8 });
  });

  it("counts who called back, how fast; a customer who got through by ringing again; dismissed; still waiting", () => {
    const r = buildCallbackReport(
      [ring("A", 100), ring("B", 100), ring("C", 100), ring("D", 100, true), ring("E", 100)],
      [out("A", 90), out("B", 40, "sumi", "Sumi"), gotThrough("C", 50)],
      7,
    );
    expect(r).toMatchObject({ missed: 5, calledBack: 2, within30m: 1, theyGotThrough: 1, dismissed: 1, waiting: 1, medianWaitMinutes: 35 });
    expect(r.byAdmin).toEqual([
      { adminId: "rina", name: "Rina", calledBack: 1, medianWaitMinutes: 10 },
      { adminId: "sumi", name: "Sumi", calledBack: 1, medianWaitMinutes: 60 },
    ]);
  });

  it("no rings: nothing to report, no median", () => {
    expect(buildCallbackReport([], [], 7)).toMatchObject({ days: 7, missed: 0, calledBack: 0, medianWaitMinutes: null, byAdmin: [] });
  });
});
