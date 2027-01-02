import { describe, expect, it } from "vitest";
import { wordFor } from "@/lib/ui-words";
import { BN } from "./bn";
import { anomalyName, briefLine, courierReason } from "./sentence-words";

// Sentences the server and the shared package put together, often with a name inside (a product, a person, a courier): the fixed
// words change language, the names never do. The English goes in exactly as daily-brief.ts, order-risk.ts and courier-trust.ts write it.

const t = (phrase: string) => wordFor(BN, phrase);
const same = (phrase: string) => phrase;

const BRIEF = [
  "Friday: 12 orders (usual 10.5, +14%) · ৳24,500 net sales",
  "Friday: no orders",
  "8 sent to the courier · 6 delivered · 2 refused — 75% delivered in full",
  "৳18,000 cash in · 3 cancelled before sending",
  "Best channel: Facebook — 5 orders, 2.1% of visits ordered",
  "Calls: 42 made, 30 answered · 12 came in, 3 missed",
  "Confirmed by phone: Rafi 12, Sumi 8 · automatic calls 4 of 10",
  "Visits from Facebook were down: 30 against a usual 80.5",
  "3 call-backs are due",
  "4 items run out within 7 days: Winter jacket — navy (today), Polo (2 days), Cap (1 day) and 1 more — reorder in Stock › Today",
  "1 refused parcel not back after 3 days — scan them in, or ask Steadfast where they are",
  "2 part deliveries to reconcile",
];
const REASONS = [
  "13 of 15 Steadfast parcels delivered, across all shops",
  "About 1 of 1 Steadfast parcel delivered, across all shops",
  "Other couriers: 5 of 6 parcels delivered (Pathao 3 of 4, RedX 2 of 2)",
  "Here: 2 delivered, 1 refused",
  "2 fraud reports by other merchants (Steadfast marks them doubtful)",
  "Little history: the rate leans on the usual 82%",
  "Refused 2 parcels here before (৳2,400 COD)",
  "First order, ৳5,000 or more",
  "Courier success rate 45% across all shops (website orders under 60% mostly don't arrive)",
  "Thin courier record: 2 parcels anywhere, so the 50% says little",
  "No thana or area on the address",
];

describe("sentences with names in them", () => {
  it("leaves the English exactly as it came", () => {
    for (const line of BRIEF) expect(briefLine(same, line)).toBe(line);
    for (const line of REASONS) expect(courierReason(same, line)).toBe(line);
    expect(anomalyName(same, "Visits from TikTok")).toBe("Visits from TikTok");
  });

  it("has no English left but names", () => {
    const names = /Facebook|Rafi|Sumi|Winter jacket — navy|Polo|Cap|Steadfast|Pathao|RedX|COD|TikTok/g;
    for (const line of BRIEF) expect(briefLine(t, line).replace(names, ""), line).not.toMatch(/[A-Za-z]/);
    for (const line of REASONS) expect(courierReason(t, line).replace(names, ""), line).not.toMatch(/[A-Za-z]/);
    expect(anomalyName(t, "Visits from TikTok")).toContain("TikTok");
  });

  it("keeps every figure", () => {
    const figures = (x: string) => (x.match(/\d[\d,.]*\d|\d/g) ?? []).sort();
    for (const line of BRIEF) expect(figures(briefLine(t, line)), line).toEqual(figures(line));
    for (const line of REASONS) expect(figures(courierReason(t, line)), line).toEqual(figures(line));
  });
});
