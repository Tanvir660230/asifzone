import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { callerContact, callerReason } from "./caller-card.service";

// The caller card (2026-12-03 plan, PR 2): GET /api/phone-calls/lookup returns who is calling, how they bought,
// what is open and why they most likely call — matched across orders (main and other number), staff, suppliers,
// partners, checkout leads and chats, with the ERP's own customer tags.

const tail = String(Date.now()).slice(-8);
const PHONE = `018${tail}`;
const ALT = `019${tail}`;
let pendingId = "";
let deliveredId = "";

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [10] });
  const delivered = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }], { customerPhone: PHONE, customerName: "Card Rahim" });
  deliveredId = delivered.id;
  await prisma.order.update({ where: { id: deliveredId }, data: { status: "DELIVERED", updatedAt: new Date(Date.now() - 30 * 86_400_000) } });
  const pending = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }], { customerPhone: PHONE, customerName: "Card Karim", altPhone: ALT });
  pendingId = pending.id;
});

afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("caller card", () => {
  it("shows the customer's orders, open first, with stats, names and the reason to call", async () => {
    const res = await (await asOwner()).get(`/api/phone-calls/lookup?phone=${encodeURIComponent(`+88${PHONE}`)}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      phone: PHONE,
      orderCount: 2,
      operator: "Robi",
      contact: null,
      stats: { delivered: 1, open: 1, cancelled: 0, returned: 0 },
      reason: { kind: "CONFIRM", orderId: pendingId },
    });
    expect(res.body.openOrders.map((o: { id: string }) => o.id)).toEqual([pendingId]);
    expect(res.body.recentOrders.map((o: { id: string }) => o.id)).toEqual([deliveredId]);
    expect(res.body.names.sort()).toEqual(["Card Karim", "Card Rahim"]);
    expect(res.body.stats.spent).toBeGreaterThan(0);
    expect(Array.isArray(res.body.tags)).toBe(true);
  });

  it("finds an order by its other number and says so", async () => {
    const res = await (await asOwner()).get(`/api/phone-calls/lookup?phone=${ALT}`);
    expect(res.body.orderCount).toBe(1);
    expect(res.body.openOrders[0]).toMatchObject({ id: pendingId, viaAltPhone: true });
  });

  it("reads a number typed in Bangla digits", async () => {
    const bangla = PHONE.replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]!);
    const res = await (await asOwner()).get(`/api/phone-calls/lookup?phone=${encodeURIComponent(bangla)}`);
    expect(res.body.phone).toBe(PHONE);
  });

  it("an unknown number is new, with nothing open", async () => {
    const res = await (await asOwner()).get("/api/phone-calls/lookup?phone=01300000001");
    expect(res.body).toMatchObject({ phone: "01300000001", customerName: null, orderCount: 0, lastOrder: null, openOrders: [], reason: { kind: "NEW" } });
  });
});

describe("callerReason", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  const days = (n: number) => new Date(now.getTime() - n * 86_400_000);
  const o = (id: string, status: string, updated = now) => ({ id, status, updatedAt: updated }) as never;

  it("orders the reasons: confirm, parcel, after delivery, returned, checkout, buyer, chat, new", () => {
    expect(callerReason({ orders: [o("a", "SHIPPED"), o("b", "PENDING")], hasLead: true, hasChat: true, now })).toEqual({ kind: "CONFIRM", orderId: "b" });
    expect(callerReason({ orders: [o("a", "SHIPPED")], hasLead: false, hasChat: false, now })).toEqual({ kind: "WHERE_IS_PARCEL", orderId: "a" });
    expect(callerReason({ orders: [o("a", "DELIVERED", days(3))], hasLead: false, hasChat: false, now })).toEqual({ kind: "AFTER_DELIVERY", orderId: "a" });
    expect(callerReason({ orders: [o("a", "RETURNED", days(10))], hasLead: false, hasChat: false, now })).toEqual({ kind: "RETURNED", orderId: "a" });
    expect(callerReason({ orders: [o("a", "DELIVERED", days(40))], hasLead: true, hasChat: false, now }).kind).toBe("FINISH_ORDER");
    expect(callerReason({ orders: [o("a", "DELIVERED", days(40))], hasLead: false, hasChat: true, now }).kind).toBe("REPEAT_BUYER");
    expect(callerReason({ orders: [], hasLead: false, hasChat: true, now }).kind).toBe("FROM_CHAT");
    expect(callerReason({ orders: [], hasLead: false, hasChat: false, now }).kind).toBe("NEW");
  });
});

describe("callerContact", () => {
  it("names staff first, then a supplier, then a partner", () => {
    expect(callerContact({ employee: { name: "Rimi" }, supplier: { displayName: "YG" }, partner: null })).toEqual({ kind: "STAFF", name: "Rimi" });
    expect(callerContact({ employee: null, supplier: { displayName: "YG" }, partner: { name: "Mehedi" } })).toEqual({ kind: "SUPPLIER", name: "YG" });
    expect(callerContact({ employee: null, supplier: null, partner: { name: "Mehedi" } })).toEqual({ kind: "PARTNER", name: "Mehedi" });
    expect(callerContact({ employee: null, supplier: null, partner: null })).toBeNull();
  });
});
