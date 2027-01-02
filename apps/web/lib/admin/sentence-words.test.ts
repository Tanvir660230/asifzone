import { describe, expect, it } from "vitest";
import { canTransitionOrder, describeOrderTransitionConsequences, describeRefusedTransition, orderStatusEnum, orderTransitionContext, LANDING_SECTION_LABELS, LANDING_TEMPLATES } from "@clothing-brand/shared";
import { fill, wordFor } from "@/lib/ui-words";
import { BN } from "./bn";
import { adSignalReason, anomalyName, briefLine, channelName, courierReason, orderMoveText, productActionTitle } from "./sentence-words";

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

  it("says what to do about a product, and keeps its size and colour", () => {
    // as product-actions.ts writes them
    expect(productActionTitle(t, "M / Black is sold out")).toBe("M / Black শেষ");
    expect(productActionTitle(t, "Restock 42 / Navy — about 1 day left")).toBe("42 / Navy আবার আনুন — আর প্রায় 1 দিন চলবে");
    for (const title of ["M is sold out", "Restock M — about 3 days left", "Refused 30% of the time", "Many look, few add to cart", "৳12,300 of stock not selling", "Converts well — show it to more people"]) {
      expect(productActionTitle(same, title)).toBe(title);
      expect(productActionTitle(t, title).replace(/^M /, ""), title).not.toMatch(/[A-Za-z]/);
    }
    for (const detail of ["Ordered 12 times in the last 30 days", "12 left, selling about 1.5 a day", "3 of 10 parcels came back (store: 12%) — check it matches the photos and sizes", "1,300 views, 1.2% added to cart (store: 3.0%) — check photos, price and size info", "No orders in 60 days — discount it, bundle it or stop restocking", "5.0% of viewers order (store: 2.0%) from only 120 views"])
      expect(t(detail), detail).not.toMatch(/[A-Za-z]/);
  });

  it("says why an order wasn't reported to an ad platform", () => {
    expect(adSignalReason(t, "order is cancelled now")).toBe("অর্ডারের অবস্থা এখন: বাতিল হয়েছে");
    expect(adSignalReason(t, "instagram chats cannot be reported to Meta")).toMatch(/^instagram চ্যাট/);
    expect(adSignalReason(t, "delivered more than 7 days ago (Meta's limit)")).toMatch(/^7 দিনের/);
    expect(adSignalReason(t, "browser details already wiped (over 90 days)")).toMatch(/90 দিনের/);
    // the platform's own error
    expect(adSignalReason(t, "Meta 500: try again")).toBe("Meta 500: try again");
    for (const reason of ["order is partly returned now", "instagram chats cannot be reported to Meta"]) expect(adSignalReason(same, reason).toLowerCase()).toBe(reason.toLowerCase());
  });

  it("names a channel and its ads", () => {
    expect(channelName(t, "Facebook ads")).toBe("Facebook বিজ্ঞাপন");
    expect(channelName(t, "Other websites")).toBe("অন্য ওয়েবসাইট");
    expect(channelName(t, "Friend or family · told staff")).toBe("বন্ধু বা আত্মীয় · স্টাফকে বলেছে");
    expect(channelName(same, "TikTok ads")).toBe("TikTok ads");
  });

  it("says what every status change does, and why one isn't allowed", () => {
    const order = { courierConsignmentId: "1", courierStatus: "in_transit", courierSyncError: null, followUpAt: "2027-01-02T00:00:00Z", couponId: "c", deletedAt: null, partialDeliveryReconciledAt: null };
    for (const from of orderStatusEnum.options)
      for (const to of orderStatusEnum.options) {
        if (from === to) continue;
        const texts = canTransitionOrder(from, to)
          ? (["COD", "EPS"] as const).flatMap((paymentMethod) => (["UNPAID", "PAID"] as const).flatMap((paymentStatus) => describeOrderTransitionConsequences(from, to, orderTransitionContext({ ...order, paymentMethod, paymentStatus })) ?? [])).map((c) => c.text)
          : [describeRefusedTransition(from, to)];
        for (const text of texts) {
          expect(orderMoveText(t, text), text).toMatch(/[\u0980-\u09FF]/);
          expect(orderMoveText(t, text).replace(/SMS/g, ""), text).not.toMatch(/[A-Za-z]/);
          expect(orderMoveText(same, text)).toBe(text);
        }
      }
  });

  it("names every landing page section and layout", () => {
    const english = [...Object.values(LANDING_SECTION_LABELS).flatMap((s) => [s.label, s.hint]), ...Object.values(LANDING_TEMPLATES).flatMap((x) => [x.name, x.description])];
    expect(english.filter((phrase) => t(phrase) === phrase)).toEqual([]);
  });

  it("puts a name in after the sentence is looked up", () => {
    expect(fill(t("{order} moved to {status}"), { order: "TH-1042", status: t("Shipped") })).toBe("TH-1042-এর অবস্থা এখন: পাঠানো হয়েছে");
    // a name that looks like a slot, or like a special replacement, stays as it is
    expect(fill("Call {name} on {phone}", { name: "{phone} $&", phone: "01" })).toBe("Call {phone} $& on 01");
    expect(fill("{missing} stays", {})).toBe("{missing} stays");
  });

  it("keeps every figure", () => {
    const figures = (x: string) => (x.match(/\d[\d,.]*\d|\d/g) ?? []).sort();
    for (const line of BRIEF) expect(figures(briefLine(t, line)), line).toEqual(figures(line));
    for (const line of REASONS) expect(figures(courierReason(t, line)), line).toEqual(figures(line));
  });
});
