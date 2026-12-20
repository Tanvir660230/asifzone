import { describe, it, expect } from "vitest";
import { orderRisk, type PhoneHistory } from "./order-risk";

const none: PhoneHistory = { delivered: 0, partial: 0, refused: 0, cancelledBeforeBooking: 0, open: 0, refusedCodValue: 0 };
const h = (p: Partial<PhoneHistory>): PhoneHistory => ({ ...none, ...p });

describe("orderRisk", () => {
  it("a first order of ordinary value is low risk, with nothing to explain", () => {
    expect(orderRisk({ history: none, orderValue: 90_000, currency: "BDT" })).toEqual({ level: "low", reasons: [], trusted: false });
  });

  it("refused twice at this store is high", () => {
    const r = orderRisk({ history: h({ refused: 2, delivered: 1, refusedCodValue: 180_000 }), orderValue: 90_000, currency: "BDT" });
    expect(r.level).toBe("high");
    expect(r.reasons[0]).toBe("Refused 2 parcels here before (৳1,800 COD)");
  });

  it("refused once and never received a parcel is high; refused once among deliveries is medium", () => {
    expect(orderRisk({ history: h({ refused: 1 }), orderValue: 90_000, currency: "BDT" }).level).toBe("high");
    expect(orderRisk({ history: h({ refused: 1, delivered: 3 }), orderValue: 90_000, currency: "BDT" }).level).toBe("medium");
  });

  it("several cancellations before booking with no delivery is medium", () => {
    const r = orderRisk({ history: h({ cancelledBeforeBooking: 2 }), orderValue: 90_000, currency: "BDT" });
    expect(r).toMatchObject({ level: "medium", reasons: ["2 earlier orders cancelled before sending"] });
  });

  it("a first order of ৳2,000 or more is medium (big first orders are refused far more often)", () => {
    expect(orderRisk({ history: none, orderValue: 200_000, currency: "BDT" })).toMatchObject({ level: "medium", reasons: ["First order, ৳2,000 or more"] });
    expect(orderRisk({ history: h({ delivered: 1 }), orderValue: 200_000, currency: "BDT" }).level).toBe("low");
  });

  it("a weak courier-wide score adds a reason and at least medium", () => {
    const r = orderRisk({ history: none, orderValue: 90_000, currency: "BDT", courierSuccessRate: 45 });
    expect(r).toMatchObject({ level: "medium", reasons: ["Courier success rate 45% across all shops"] });
    expect(orderRisk({ history: none, orderValue: 90_000, currency: "BDT", courierSuccessRate: null }).level).toBe("low");
  });

  describe("website orders (Tahafi Dec 2026: 80%+ score delivered ~66%, 50–79% ~34%, new number 26%, under 50% 9%)", () => {
    const web = { history: none, orderValue: 150_000, currency: "BDT", fromWebsite: true } as const;

    it("a courier score under 80 is medium on a website order, but not on a chat order", () => {
      expect(orderRisk({ ...web, courierSuccessRate: 75, courierParcels: 12 })).toMatchObject({
        level: "medium",
        reasons: ["Courier success rate 75% across all shops (website orders under 80% mostly don't arrive)"],
      });
      expect(orderRisk({ ...web, fromWebsite: false, courierSuccessRate: 75, courierParcels: 12 }).level).toBe("low");
      expect(orderRisk({ ...web, courierSuccessRate: 85, courierParcels: 12 }).level).toBe("low");
    });

    it("a courier score under 50 is high on a website order", () => {
      expect(orderRisk({ ...web, courierSuccessRate: 40, courierParcels: 10 }).level).toBe("high");
      expect(orderRisk({ ...web, fromWebsite: false, courierSuccessRate: 40, courierParcels: 10 }).level).toBe("medium");
    });

    it("a number with no parcels at any courier and none here is medium on a website order only", () => {
      expect(orderRisk({ ...web, courierSuccessRate: null, courierParcels: 0 })).toMatchObject({
        level: "medium",
        reasons: ["New number: no parcels with any courier yet"],
      });
      expect(orderRisk({ ...web, fromWebsite: false, courierSuccessRate: null, courierParcels: 0 }).level).toBe("low");
      expect(orderRisk({ ...web, history: h({ delivered: 1 }), courierSuccessRate: null, courierParcels: 0 }).level).toBe("low");
    });

    it("an unchecked number stays as it was (nothing known is not a risk)", () => {
      expect(orderRisk({ ...web, courierSuccessRate: null, courierParcels: null }).level).toBe("low");
    });
  });

  it("two or more deliveries and no refusal is trusted", () => {
    expect(orderRisk({ history: h({ delivered: 2 }), orderValue: 300_000, currency: "BDT" })).toEqual({ level: "low", reasons: [], trusted: true });
  });
});

// Tahafi, 567 resolved website orders (Nov 25 – Dec 20 2026): each weak signal alone moves little, together they decide.
// Points: no parcels anywhere or a 50–79% score 2, under 50% 4, a good score on fewer than 10 parcels 1; an address of
// 1–2 words 2, 3–4 words 1; no thana 1; a single name 1; another unfinished order from the number 1.
// 0–1 points delivered 74%, 2–3 points 40%, 4 or more 15%.
describe("orderRisk: the small signals of a website order add up (2026-12-20)", () => {
  const web = { history: none, orderValue: 150_000, currency: "BDT", fromWebsite: true, courierSuccessRate: 100, courierParcels: 40, addressWords: 8, hasArea: true, nameWords: 2 } as const;

  it("a full address, a full name and a deep good record stay low", () => {
    expect(orderRisk(web)).toEqual({ level: "low", reasons: [], trusted: false });
  });

  it("a good score on a thin record is said, but alone it is not a risk", () => {
    const r = orderRisk({ ...web, courierParcels: 3 });
    expect(r).toMatchObject({ level: "low", reasons: ["Thin courier record: 3 parcels anywhere, so the 100% says little"] });
  });

  it("a thin record with a two-word address is medium", () => {
    const r = orderRisk({ ...web, courierParcels: 3, addressWords: 2 });
    expect(r.level).toBe("medium");
    expect(r.reasons).toContain("Very short address (2 words)");
  });

  it("a new number with a short address, no thana and a single name is high", () => {
    const r = orderRisk({ ...web, courierSuccessRate: null, courierParcels: 0, addressWords: 3, hasArea: false, nameWords: 1 });
    expect(r.level).toBe("high");
    expect(r.reasons).toEqual(["New number: no parcels with any courier yet", "Short address (3 words)", "No thana or area on the address", "Only one name given"]);
  });

  it("another unfinished order from the same number counts", () => {
    const r = orderRisk({ ...web, history: h({ open: 1 }), courierParcels: 3 });
    expect(r.level).toBe("medium");
    expect(r.reasons).toContain("Another order from this number is not finished yet");
  });

  it("a buyer who received parcels here is not judged on the address or the name", () => {
    expect(orderRisk({ ...web, history: h({ delivered: 1 }), addressWords: 1, hasArea: false, nameWords: 1 })).toMatchObject({ level: "low", reasons: [] });
  });

  it("orders taken by staff are not scored this way: someone has already spoken to the buyer", () => {
    expect(orderRisk({ ...web, fromWebsite: false, addressWords: 1, hasArea: false, nameWords: 1, courierParcels: 3 })).toMatchObject({ level: "low", reasons: [] });
  });

  it("fraud reports by other merchants raise any order to medium (chat orders with reports: 47% refused vs 21%)", () => {
    const r = orderRisk({ history: none, orderValue: 150_000, currency: "BDT", fromWebsite: false, courierSuccessRate: 95, courierParcels: 20, fraudReports: 2 });
    expect(r).toMatchObject({ level: "medium", reasons: ["2 fraud reports by other merchants"] });
  });
});
