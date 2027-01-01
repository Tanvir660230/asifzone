import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { courierTrust } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { captureCheckoutLead, listCheckoutLeads } from "../checkout-leads/checkout-lead.service";
import { courierRecordsByPhone, deliveryScoresByCustomerId } from "./courier-score.service";

// One courier record per phone (2026-12-28, the owner: "the score is one thing here and another thing there, and an
// incomplete order does not say whether the number took parcels elsewhere"). Every page reads the phone's latest stored
// check — Steadfast and the other couriers — whichever customer record or lead the number sits on.

const tail = String(Date.now()).slice(-8);
const SHARED = `017${tail}`;
const LEAD_ONLY = `016${tail}`;
const OTHERS = [{ name: "Pathao", delivered: 9, returned: 1 }];
let first = "";
let second = "";
let variantId = "";

const check = (phone: string, at: Date, over: Record<string, unknown> = {}) =>
  prisma.courierScoreCheck.create({
    data: { phone, successRate: 75, cancellationRate: 25, deliveredCount: 3, cancelledCount: 1, totalParcels: 4, volumeRange: "4", fraudReports: 0, source: "admin", checkedAt: at, ...over },
  });

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [10], basePrice: 1200 });
  variantId = variants[0]!.id;
  // The same number on two customer records (two guest checkouts): only the first was ever checked.
  first = (await prisma.customer.create({ data: { name: "Record One", phone: SHARED, deliverySuccessRate: 50, deliveryTotalParcels: 2, deliveryScoreCheckedAt: new Date(Date.now() - 20 * 86_400_000) } })).id;
  second = (await prisma.customer.create({ data: { name: "Record Two", phone: SHARED } })).id;
  await check(SHARED, new Date(Date.now() - 2 * 86_400_000), { otherCouriers: OTHERS });
  // A later check where the other couriers were not looked up: it must not hide what is known about them.
  await check(SHARED, new Date(Date.now() - 3_600_000), { successRate: 80, deliveredCount: 4, cancelledCount: 1, totalParcels: 5, volumeRange: "5" });
  await check(LEAD_ONLY, new Date(Date.now() - 3_600_000), { otherCouriers: OTHERS, source: "lead" });
});

afterAll(async () => {
  await prisma.checkoutLead.deleteMany({ where: { phone: { in: [SHARED, LEAD_ONLY] } } });
  await prisma.courierScoreCheck.deleteMany({ where: { phone: { in: [SHARED, LEAD_ONLY] } } });
  await prisma.customer.deleteMany({ where: { id: { in: [first, second] } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("one courier record per phone", () => {
  it("reads the phone's newest check, keeping the other couriers an earlier check found", async () => {
    const record = (await courierRecordsByPhone([`+88${SHARED}`])).get(SHARED);
    expect(record).toMatchObject({ successRate: 80, totalParcels: 5, successParcels: 4, cancelledParcels: 1, otherCouriers: OTHERS });
  });

  it("gives every customer record on the number the same record", async () => {
    const scores = await deliveryScoresByCustomerId([first, second]);
    expect(scores.get(second)).toMatchObject({ successRate: 80, totalParcels: 5, otherCouriers: OTHERS });
    expect(scores.get(first)).toEqual(scores.get(second));
  });

  it("keeps a customer's stored score when the phone has no stored check", async () => {
    const old = await prisma.customer.create({ data: { name: "Old Score", phone: `015${tail}`, deliverySuccessRate: 90, deliveryTotalParcels: 10, deliveryScoreCheckedAt: new Date() } });
    const scores = await deliveryScoresByCustomerId([old.id]);
    await prisma.customer.delete({ where: { id: old.id } });
    expect(scores.get(old.id)).toMatchObject({ successRate: 90, totalParcels: 10 });
  });

  it("an incomplete order carries the whole record, other couriers included, and the same verdict as an order", async () => {
    await captureCheckoutLead({ phone: LEAD_ONLY, name: "Lead Buyer", shippingDistrict: "Dhaka", shippingArea: "Mirpur", shippingAddressLine: "House 4, Road 2", items: [{ variantId, quantity: 2 }], source: "CHECKOUT" });
    await prisma.checkoutLead.updateMany({ where: { phone: LEAD_ONLY }, data: { lastActivityAt: new Date(Date.now() - 3_600_000) } });
    const lead = (await listCheckoutLeads("open")).find((l) => l.phone === LEAD_ONLY)!;
    expect(lead.courierScore).toMatchObject({ successRate: 75, totalParcels: 4, otherCouriers: OTHERS });
    // 3 of 4 with Steadfast and 9 of 10 with Pathao: the verdict counts both.
    expect(courierTrust({ score: lead.courierScore }).others).toMatchObject({ delivered: 9, parcels: 10 });
    // The short form the call order uses is the same record.
    expect(lead.deliveryScore).toMatchObject({ successRate: 75, total: 4 });
  });

  it("the call card shows the record of a number that has no customer yet, and what they left in the bag", async () => {
    const res = await (await asOwner()).get(`/api/phone-calls/lookup?phone=${LEAD_ONLY}`);
    expect(res.status).toBe(200);
    expect(res.body.customerId).toBeNull();
    expect(res.body.courierScore).toMatchObject({ successRate: 75, otherCouriers: OTHERS });
    expect(res.body.lead).toMatchObject({ name: "Lead Buyer", address: { line: "House 4, Road 2", area: "Mirpur", district: "Dhaka" } });
    expect(res.body.lead.items).toHaveLength(1);
    expect(res.body.lead.items[0]).toMatchObject({ quantity: 2, price: 1200 });
    expect(res.body.lead.items[0].name).toBeTruthy();
  });

  it("the call card's order carries each line with its picture, the amount and the address to read back", async () => {
    const order = await placeOrder([{ variantId, quantity: 1 }], { customerPhone: SHARED, customerName: "Record One" });
    const res = await (await asOwner()).get(`/api/phone-calls/lookup?phone=${SHARED}`);
    const open = res.body.openOrders.find((o: { id: string }) => o.id === order.id);
    expect(open.lines).toHaveLength(1);
    expect(open.lines[0]).toMatchObject({ quantity: 1 });
    expect(open.lines[0]).toHaveProperty("imageUrl");
    expect(open.address.district).toBeTruthy();
    expect(typeof open.address.line).toBe("string");
    // The card's record is the phone's, not one customer record's.
    expect(res.body.courierScore).toMatchObject({ successRate: 80, otherCouriers: OTHERS });
  });
});
