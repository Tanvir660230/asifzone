import { describe, expect, it } from "vitest";
import { leadCallPriority, leadRisk, type CheckoutLeadDto } from "@clothing-brand/shared";

// Who an operator calls first among the incomplete orders due now (calling mode and the list share this order).
const now = new Date("2026-12-14T08:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

function lead(over: Partial<CheckoutLeadDto> = {}): CheckoutLeadDto {
  return {
    id: "l",
    phone: "01700000000",
    name: null,
    email: null,
    shippingDistrict: null,
    shippingArea: null,
    shippingAddressLine: null,
    complete: false,
    items: [],
    value: 1000,
    source: "CHECKOUT",
    landingSlug: null,
    status: "OPEN",
    outcome: null,
    reason: null,
    attempts: 0,
    note: null,
    nextCallAt: minutesAgo(1),
    lastActivityAt: minutesAgo(60),
    createdAt: minutesAgo(60),
    closedAt: null,
    orderId: null,
    deliveryScore: null,
    courierScore: null,
    earlierOrders: 0,
    history: { delivered: 0, returned: 0, cancelled: 0, open: 0 },
    resumeUrl: "",
    ...over,
  };
}
const score = (rate: number | null, fraud = 0, total = 10) => ({ successRate: rate, cancellationRate: null, total, volumeRange: null, fraudReports: fraud, checkedAt: null });
const p = (l: CheckoutLeadDto) => leadCallPriority(l, now);

describe("leadCallPriority", () => {
  it("a shopper who reached the address step comes before one who only typed a number", () => {
    expect(p(lead({ complete: true }))).toBeGreaterThan(p(lead()));
  });

  it("a fresh lead comes before a day-old one of the same worth", () => {
    expect(p(lead({ lastActivityAt: minutesAgo(30) }))).toBeGreaterThan(p(lead({ lastActivityAt: minutesAgo(24 * 60) })));
  });

  it("a bigger bag comes first, but value alone never outranks an address", () => {
    expect(p(lead({ value: 4000 }))).toBeGreaterThan(p(lead({ value: 800 })));
    expect(p(lead({ complete: true, value: 500 }))).toBeGreaterThan(p(lead({ value: 50_000 })));
  });

  it("a risky number or a returner sinks to the end; a good courier record lifts", () => {
    expect(p(lead({ deliveryScore: score(95) }))).toBeGreaterThan(p(lead()));
    expect(p(lead({ complete: true, deliveryScore: score(40) }))).toBeLessThan(p(lead()));
    expect(p(lead({ complete: true, deliveryScore: score(95, 2) }))).toBeLessThan(p(lead()));
    expect(p(lead({ complete: true, earlierOrders: 3, history: { delivered: 0, returned: 2, cancelled: 1, open: 0 } }))).toBeLessThan(p(lead()));
  });

  it("an unanswered try lowers the lead a little", () => {
    expect(p(lead({ attempts: 1 }))).toBeLessThan(p(lead()));
  });

  it("judges a lead by the phone's whole record: parcels with other couriers and this store's own history count", () => {
    const record = (over: Partial<NonNullable<CheckoutLeadDto["courierScore"]>> = {}): NonNullable<CheckoutLeadDto["courierScore"]> => ({
      successRate: 20, totalParcels: 5, successParcels: 1, cancelledParcels: 4, cancellationRate: 80, volumeRange: "5", fraudReports: 0, checkedAt: minutesAgo(30), ...over,
    });
    // Steadfast alone says risky (1 of 5); with 18 of 19 delivered by another courier it is no longer a number to skip —
    // its returns still make it one to call first.
    expect(leadRisk(lead({ courierScore: record() }))).toBe("risky");
    expect(leadRisk(lead({ courierScore: record({ otherCouriers: [{ name: "Pathao", delivered: 18, returned: 1 }] }) }))).toBe("mixed");
    // Two parcels refused at this store sink a number the couriers call fine.
    const fine = record({ successRate: 90, totalParcels: 10, successParcels: 9, cancelledParcels: 1 });
    expect(leadRisk(lead({ courierScore: fine }))).toBe("good");
    expect(leadRisk(lead({ courierScore: fine, history: { delivered: 0, returned: 2, cancelled: 0, open: 0 } }))).toBe("risky");
    // No record yet: the short score still answers.
    expect(leadRisk(lead({ deliveryScore: score(90) }))).toBe("good");
  });
});
