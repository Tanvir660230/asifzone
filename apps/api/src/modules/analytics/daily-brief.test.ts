import { describe, it, expect } from "vitest";
import { BRIEF_SMS_MAX, composeBrief, type BriefInput } from "./daily-brief";

const counts = (p: Partial<BriefInput["day"]> = {}): BriefInput["day"] => ({
  placed: 0,
  placed_web: 0,
  placed_landing: 0,
  placed_phone: 0,
  confirmed: 0,
  cancelled: 0,
  booked: 0,
  booked_cod_value: 0,
  shipped: 0,
  delivered: 0,
  partially_delivered: 0,
  returned: 0,
  ...p,
});

const base: BriefInput = {
  date: "2026-10-20", // a Tuesday
  currency: "BDT",
  day: counts({ placed: 34, confirmed: 30, booked: 30, delivered: 25, partially_delivered: 1, returned: 2, cancelled: 3 }),
  typical: counts({ placed: 28, confirmed: 25, booked: 24, delivered: 22, returned: 2, cancelled: 2 }),
  netSales: 18400,
  cashIn: 20100,
  topChannel: { label: "Facebook ads", orders: 12, conversionRate: 0.031 },
  queues: { awaitingConfirmation: 5, onHold: 2, holdsDue: 3, readyToBook: 7, withCourier: 40, withCourierCod: 31000, stuckWithCourier: 0, partialToReconcile: 0, returnsNotBack: 0, returnNotBackDays: 14 },
  anomalies: [],
};

describe("composeBrief", () => {
  it("leads with orders and sales against the usual weekday", () => {
    const b = composeBrief(base);
    expect(b.headline).toBe("Tuesday: 34 orders (usual 28, +21%) · ৳18,400 net sales");
    expect(b.lines).toEqual([
      "30 sent to the courier · 25 delivered · 2 refused — 89% delivered in full",
      "৳20,100 cash in · 3 cancelled before sending",
      "Best channel: Facebook ads — 12 orders, 3.1% of visits ordered",
    ]);
  });

  it("says how the phones went: calls made and answered, calls missed, and who confirmed how many", () => {
    const b = composeBrief({
      ...base,
      calls: { made: 42, answered: 30, incoming: 12, missed: 3, confirmedBy: [{ name: "Sumi", confirmed: 8 }, { name: "Rafi", confirmed: 12 }, { name: "Nila", confirmed: 0 }], auto: { called: 10, confirmed: 4 } },
    });
    expect(b.lines.slice(3)).toEqual([
      "Calls: 42 made, 30 answered · 12 came in, 3 missed",
      "Confirmed by phone: Rafi 12, Sumi 8 · automatic calls 4 of 10",
    ]);
  });

  it("leaves the phone lines out on a day without calls, and names only what happened", () => {
    expect(composeBrief({ ...base, calls: { made: 0, answered: 0, incoming: 0, missed: 0, confirmedBy: [], auto: null } }).lines).toHaveLength(3);
    const b = composeBrief({ ...base, calls: { made: 5, answered: 2, incoming: 0, missed: 0, confirmedBy: [], auto: { called: 6, confirmed: 0 } } });
    expect(b.lines.slice(3)).toEqual(["Calls: 5 made, 2 answered", "Confirmed by phone: automatic calls 0 of 6"]);
  });

  it("lists what needs doing now, most urgent first, and skips empty queues", () => {
    expect(composeBrief(base).watch).toEqual(["3 call-backs are due", "7 confirmed orders not sent to the courier yet", "5 orders waiting to be confirmed"]);
  });

  it("leads the to-do with the books' own warnings, critical first; info items stay on Home", () => {
    const b = composeBrief({
      ...base,
      moneyAlerts: [
        { severity: "warning", title: "Ad spend missing — profit looks higher than it is", count: 6 },
        { severity: "info", title: "Finance checks not run this week", count: 1 },
        { severity: "critical", title: "Financial events failed to post", count: 2 },
      ],
    });
    expect(b.todo.slice(0, 2)).toEqual(["Financial events failed to post (2)", "Ad spend missing — profit looks higher than it is (6)"]);
    expect(b.todo.join(" ")).not.toMatch(/checks not run/);
  });

  it("says when refused parcels haven't come back, so they are chased", () => {
    const b = composeBrief({ ...base, queues: { ...base.queues, returnsNotBack: 5 } });
    expect(b.todo).toContain("5 refused parcels not back after 14 days — scan them in, or ask Steadfast where they are");
  });

  it("warns which sizes run out within a week, soonest first, at most three by name", () => {
    const b = composeBrief({
      ...base,
      runningOut: [
        { name: "Cap — White B · L", daysLeft: 4.2 },
        { name: "Royal Amber · 6ml", daysLeft: 0.6 },
        { name: "Cap — New A · XL", daysLeft: 2 },
        { name: "Zayan · 12ml", daysLeft: 6.9 },
      ],
    });
    expect(b.todo).toContain("4 items run out within 7 days: Royal Amber · 6ml (today), Cap — New A · XL (2 days), Cap — White B · L (4 days) and 1 more — reorder in Stock › Today");
    expect(composeBrief({ ...base, runningOut: [{ name: "Zayan · 12ml", daysLeft: 1 }] }).todo).toContain("1 item runs out within 7 days: Zayan · 12ml (1 day) — reorder in Stock › Today");
    expect(composeBrief({ ...base, runOutDays: 14, runningOut: [{ name: "Zayan · 12ml", daysLeft: 9 }] }).todo.join()).toContain("runs out within 14 days");
    expect(composeBrief({ ...base, runningOut: [] }).todo.some((t) => t.includes("run out"))).toBe(false);
    expect(composeBrief(base).todo.some((t) => t.includes("run out"))).toBe(false);
  });

  it("puts anomalies first, in plain words", () => {
    const b = composeBrief({
      ...base,
      anomalies: [{ key: "returned", label: "Refused parcels", direction: "up", value: 9, expected: 2, changePct: 350, score: 4 }],
      queues: { ...base.queues, holdsDue: 0, readyToBook: 0, awaitingConfirmation: 0, stuckWithCourier: 12, partialToReconcile: 2 },
    });
    expect(b.watch).toEqual(["Refused parcels were up: 9 against a usual 2", "12 parcels with the courier for over 5 days", "2 part deliveries to reconcile"]);
    expect(b.unusual).toEqual(["Refused parcels were up: 9 against a usual 2"]);
    expect(b.todo).toEqual(["12 parcels with the courier for over 5 days", "2 part deliveries to reconcile"]);
  });

  it("a quiet day says so instead of inventing concerns", () => {
    const b = composeBrief({
      ...base,
      day: counts(),
      typical: counts(),
      netSales: 0,
      cashIn: 0,
      topChannel: null,
      queues: { awaitingConfirmation: 0, onHold: 0, holdsDue: 0, readyToBook: 0, withCourier: 0, withCourierCod: 0, stuckWithCourier: 0, partialToReconcile: 0, returnsNotBack: 0, returnNotBackDays: 14 },
    });
    expect(b.headline).toBe("Tuesday: no orders");
    expect(b.lines).toEqual([]);
    expect(b.watch).toEqual([]);
  });

  it("fits the brief in one plain SMS with the store name in front", () => {
    const b = composeBrief(base);
    expect(b.sms).toBe("Tue: 34 orders, BDT 18,400 sales, 25 delivered. Now: 5 to confirm, 7 to send, 3 call-backs.");
    const busy = composeBrief({ ...base, day: counts({ placed: 1234, delivered: 999 }), netSales: 12_345_678, queues: { ...base.queues, awaitingConfirmation: 999, readyToBook: 999, holdsDue: 999, stuckWithCourier: 999 } });
    expect(`A Long Store Name Ltd: ${busy.sms}`.length).toBeLessThanOrEqual(BRIEF_SMS_MAX);
    expect(/^[ -~]*$/.test(busy.sms)).toBe(true);
    const quiet = composeBrief({ ...base, queues: { ...base.queues, awaitingConfirmation: 0, readyToBook: 0, holdsDue: 0 } });
    expect(quiet.sms.endsWith("Nothing waiting.")).toBe(true);
  });
});
