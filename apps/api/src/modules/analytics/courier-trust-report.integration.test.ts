import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { OrderStatus } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, ownerId, trackOrder } from "../../test-fixtures";
import { createManualOrder } from "../orders/order.service";
import { getCustomerDetailAdmin } from "../customers/customer.service";
import { getCourierTrustReport, type CourierTrustReport } from "./courier-trust-report.service";

const tail = String(Date.now()).slice(-7);
const RISKY_PHONE = `0185${tail}`;
const SAFE_PHONE = `0186${tail}`;
const LATE_PHONE = `0187${tail}`;
const WAITING_PHONE = `0189${tail}`;
const PHONES = [RISKY_PHONE, SAFE_PHONE, LATE_PHONE, WAITING_PHONE];
const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

async function order(phone: string, status: OrderStatus, bookedAt: Date | null) {
  const { variants } = await createStockedProduct({ stocks: [5], basePrice: 900 });
  const o = await createManualOrder(
    {
      items: [{ variantId: variants[0]!.id, quantity: 1 }],
      customerName: "Vitest Courier Trust",
      customerPhone: phone,
      shippingDivision: "Dhaka",
      shippingDistrict: "Dhaka",
      shippingArea: "Area",
      shippingAddressLine: "House 1",
      paymentMethod: "COD",
    } as never,
    await ownerId(),
  );
  trackOrder(o.id);
  await prisma.order.update({ where: { id: o.id }, data: { status, courierBookedAt: bookedAt } });
  return o;
}

async function check(phone: string, at: Date, delivered: number, cancelled: number, fraudReports = 0) {
  await prisma.courierScoreCheck.create({
    data: {
      phone,
      successRate: Math.round((delivered / (delivered + cancelled)) * 100),
      deliveredCount: delivered,
      cancelledCount: cancelled,
      totalParcels: delivered + cancelled,
      fraudReports,
      source: "admin",
      checkedAt: at,
    },
  });
}

const level = (r: CourierTrustReport, l: string) => r.accuracy.rows.find((x) => x.level === l) ?? { parcels: 0, delivered: 0, refused: 0 };

let before: CourierTrustReport;
let after: CourierTrustReport;
let waitingId: string;
let waitingCustomerId: string;

beforeAll(async () => {
  before = await getCourierTrustReport();
  // Checked Risky before booking, then refused.
  await check(RISKY_PHONE, daysAgo(12), 2, 8);
  await order(RISKY_PHONE, "RETURNED", daysAgo(10));
  // Checked Safe before booking, then delivered.
  await check(SAFE_PHONE, daysAgo(12), 20, 0);
  await order(SAFE_PHONE, "DELIVERED", daysAgo(10));
  // Checked only after booking: it already knew the outcome, so it does not count.
  await order(LATE_PHONE, "RETURNED", daysAgo(10));
  await check(LATE_PHONE, daysAgo(5), 0, 9);
  // Not booked yet, with a Risky record on the customer.
  const w = await order(WAITING_PHONE, "PENDING", null);
  waitingId = w.id;
  waitingCustomerId = (await prisma.order.findUniqueOrThrow({ where: { id: w.id }, select: { customerId: true } })).customerId!;
  // The check and the customer record are written together, so they say the same thing.
  await check(WAITING_PHONE, daysAgo(1), 1, 9, 2);
  await prisma.customer.update({
    where: { id: waitingCustomerId },
    data: { deliverySuccessRate: 10, deliveryTotalParcels: 10, deliverySuccessParcels: 1, deliveryCancelledParcels: 9, deliveryFraudReports: 2, deliveryScoreCheckedAt: daysAgo(1) },
  });
  after = await getCourierTrustReport();
});

afterAll(async () => {
  await prisma.courierScoreCheck.deleteMany({ where: { phone: { in: PHONES } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("courier check report", () => {
  it("counts each finished parcel under the level of the phone's last check before booking", () => {
    expect(level(after, "RISKY").parcels - level(before, "RISKY").parcels).toBe(1);
    expect(level(after, "RISKY").refused - level(before, "RISKY").refused).toBe(1);
    expect(level(after, "SAFE").parcels - level(before, "SAFE").parcels).toBe(1);
    expect(level(after, "SAFE").delivered - level(before, "SAFE").delivered).toBe(1);
  });

  it("leaves out a check made after booking", () => {
    const total = (r: CourierTrustReport) => r.accuracy.rows.reduce((s, x) => s + x.parcels, 0);
    expect(total(after) - total(before)).toBe(2);
  });

  it("lists an unbooked order with a Risky record, with its reasons", () => {
    const w = after.waiting.orders.find((o) => o.id === waitingId);
    expect(w).toBeDefined();
    expect(w!.level).toBe("RISKY");
    expect(w!.pct).toBeLessThan(55);
    expect(w!.reasons.join(" ")).toMatch(/1 of 10 Steadfast parcels delivered/);
    expect(w!.reasons.join(" ")).toMatch(/2 fraud reports/);
    expect(after.waiting.risky).toBeGreaterThanOrEqual(1);
  });

  it("gives the customer page the stored score and the phone's checks", async () => {
    const c = await getCustomerDetailAdmin(waitingCustomerId);
    expect(c.deliveryScore).toMatchObject({ successRate: 10, successParcels: 1, cancelledParcels: 9, fraudReports: 2 });
    expect(c.courierChecks).toHaveLength(1);
    expect(c.courierChecks[0]).toMatchObject({ successRate: 10, totalParcels: 10 });
  });
});
