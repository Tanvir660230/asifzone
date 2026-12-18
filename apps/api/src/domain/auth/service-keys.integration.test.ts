import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { cleanupFixtures, createStockedProduct, ownerId, RUN, trackOrder } from "../../test-fixtures";

// Service keys (the Tahafi chat app, 2026-11-15): a desktop app sends chat orders the owner confirmed and reads their
// status back. It cannot hold a staff session (15-minute cookies + CSRF), so it authenticates with a long random key
// an OWNER creates in Settings → Integrations. A key opens exactly four routes and nothing else (since 2026-12-04 also a phone's past orders, since 2026-12-08 its courier score); it acts as the owner
// who created it, with no more than orders.read / orders.manage.

const CSRF = "vitest-csrf";
const owner = (adminId: string) => {
  const cookies = [`access_token=${signAccessToken({ adminId, role: "OWNER" })}`, `csrf_token=${CSRF}`];
  return {
    get: (url: string) => request(app).get(url).set("Cookie", cookies).set("X-CSRF-Token", CSRF),
    post: (url: string, body: object = {}) => request(app).post(url).set("Cookie", cookies).set("X-CSRF-Token", CSRF).send(body),
  };
};
const withKey = (key: string) => ({
  get: (url: string) => request(app).get(url).set("Authorization", `Bearer ${key}`),
  post: (url: string, body: object = {}, headers: Record<string, string> = {}) => request(app).post(url).set("Authorization", `Bearer ${key}`).set(headers).send(body),
  patch: (url: string, body: object = {}, headers: Record<string, string> = {}) => request(app).patch(url).set("Authorization", `Bearer ${key}`).set(headers).send(body),
});

let ownerAdmin: string;
let staffAdmin: string;
let key: string;
let keyId: string;
let variantId: string;

const orderBody = (phone: string) => ({
  items: [{ variantId, quantity: 1 }],
  customerName: "Vitest Chat Order",
  customerPhone: phone,
  shippingDivision: "Dhaka",
  shippingDistrict: "Dhaka",
  shippingArea: "Mirpur",
  shippingAddressLine: "House 10, Road 2",
  paymentMethod: "COD",
  confirmNow: true,
  notes: "Chat order (Facebook)",
});

beforeAll(async () => {
  ownerAdmin = await ownerId();
  staffAdmin = (
    await prisma.adminUser.create({ data: { name: `vitest staff ${RUN}`, email: `vitest-key-staff-${RUN}@example.com`, passwordHash: "x", role: "STAFF" } })
  ).id;
  variantId = ((await createStockedProduct({ stocks: [10], basePrice: 1390 })) as { variants: Array<{ id: string }> }).variants[0]!.id;
  const res = await owner(ownerAdmin).post("/api/settings/service-keys", { name: `vitest chat app ${RUN}` });
  expect(res.status).toBe(201);
  key = res.body.key;
  keyId = res.body.serviceKey.id;
});

afterAll(async () => {
  await cleanupFixtures();
  await prisma.serviceKey.deleteMany({ where: { name: { startsWith: "vitest" } } });
  await prisma.auditLog.deleteMany({ where: { adminId: staffAdmin } });
  await prisma.adminUser.deleteMany({ where: { id: staffAdmin } });
  await prisma.$disconnect();
});

describe("service keys", () => {
  it("an owner creates a key: it is shown once and only its hash is stored", async () => {
    expect(key).toMatch(/^azk_[A-Za-z0-9_-]{40,}$/);
    const row = await prisma.serviceKey.findUniqueOrThrow({ where: { id: keyId } });
    expect(row.keyHash).not.toContain(key);
    expect(key.startsWith(row.prefix)).toBe(true);
    const list = await owner(ownerAdmin).get("/api/settings/service-keys");
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain(key);
    expect(list.body.serviceKeys.some((k: { id: string }) => k.id === keyId)).toBe(true);
  });

  it("staff cannot create keys", async () => {
    const cookies = [`access_token=${signAccessToken({ adminId: staffAdmin, role: "STAFF" })}`, `csrf_token=${CSRF}`];
    const res = await request(app).post("/api/settings/service-keys").set("Cookie", cookies).set("X-CSRF-Token", CSRF).send({ name: "vitest staff key" });
    expect(res.status).toBe(403);
  });

  it("the key creates a confirmed order; the same idempotency key returns the same order", async () => {
    const first = await withKey(key).post("/api/orders/admin", orderBody("01712345681"), { "Idempotency-Key": `vitest-chat-${RUN}-1` });
    expect(first.status).toBe(201);
    trackOrder(first.body.order.id);
    expect(first.body.order.status).toBe("CONFIRMED");
    const again = await withKey(key).post("/api/orders/admin", orderBody("01712345681"), { "Idempotency-Key": `vitest-chat-${RUN}-1` });
    expect(again.body.order.id).toBe(first.body.order.id);
    // The order's audit row says it came through the key.
    const audit = await prisma.auditLog.findFirst({ where: { entityType: "orders", entityId: first.body.order.id }, orderBy: { createdAt: "desc" } });
    expect((audit?.metadata as { viaKey?: string } | null)?.viaKey).toBe(key.slice(0, 12));
  });

  it("the key reads the status of orders by id", async () => {
    const created = await withKey(key).post("/api/orders/admin", orderBody("01712345682"), { "Idempotency-Key": `vitest-chat-${RUN}-2` });
    trackOrder(created.body.order.id);
    const res = await withKey(key).post("/api/orders/bulk/get", { ids: [created.body.order.id] });
    expect(res.status).toBe(200);
    expect(res.body.orders[0].status).toBe("CONFIRMED");
  });

  it("the key reads a phone's past orders, without the address", async () => {
    const created = await withKey(key).post("/api/orders/admin", orderBody("01712345684"), { "Idempotency-Key": `vitest-chat-${RUN}-4` });
    trackOrder(created.body.order.id);
    // Any usual way of writing the number finds it.
    const res = await withKey(key).post("/api/orders/bulk/by-phone", { phones: ["+880 1712-345684", "01712345699"] });
    expect(res.status).toBe(200);
    const mine = res.body.orders.filter((o: { id: string }) => o.id === created.body.order.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ orderNumber: created.body.order.orderNumber, phone: "01712345684", status: "CONFIRMED" });
    expect(mine[0].items[0]).toMatchObject({ quantity: 1 });
    expect(JSON.stringify(res.body)).not.toContain("House 10");
    expect(mine[0]).not.toHaveProperty("shippingAddressLine");
    // Too many phones, or a number that is not a mobile, is refused.
    expect((await withKey(key).post("/api/orders/bulk/by-phone", { phones: Array.from({ length: 51 }, () => "01712345684") })).status).toBe(400);
    expect((await withKey(key).post("/api/orders/bulk/by-phone", { phones: ["12345"] })).status).toBe(400);
  });

  it("the key reads a phone's courier score: the stored one, never the address (2026-12-08)", async () => {
    const created = await withKey(key).post("/api/orders/admin", orderBody("01712345685"), { "Idempotency-Key": `vitest-chat-${RUN}-5` });
    trackOrder(created.body.order.id);
    const customerId = (await prisma.order.findUniqueOrThrow({ where: { id: created.body.order.id }, select: { customerId: true } })).customerId!;
    await prisma.customer.update({
      where: { id: customerId },
      data: { deliverySuccessRate: 92, deliveryCancellationRate: 8, deliveryTotalParcels: 25, deliveryVolumeRange: "25+", deliveryFraudReports: 1, deliveryScoreCheckedAt: new Date() },
    });
    // The stored check the customer's score came from (a check is kept by phone since 2026-12-08).
    await prisma.courierScoreCheck.create({ data: { phone: "01712345685", successRate: 92, cancellationRate: 8, totalParcels: 25, volumeRange: "25+", fraudReports: 1, source: "admin" } });
    const res = await withKey(key).post("/api/orders/bulk/courier-score", { phones: ["+880 1712-345685"] });
    expect(res.status).toBe(200);
    expect(res.body.scores).toEqual([
      expect.objectContaining({ phone: "01712345685", status: "OK", successRate: 92, cancellationRate: 8, totalParcels: 25, volumeRange: "25+", fraudReports: 1, cached: true, error: null }),
    ]);
    expect(JSON.stringify(res.body)).not.toContain("House 10");
    // More than 5 phones, or a number that is not a mobile, is refused.
    expect((await withKey(key).post("/api/orders/bulk/courier-score", { phones: Array.from({ length: 6 }, () => "01712345685") })).status).toBe(400);
    expect((await withKey(key).post("/api/orders/bulk/courier-score", { phones: ["12345"] })).status).toBe(400);
    await prisma.courierScoreCheck.deleteMany({ where: { phone: "01712345685" } });
  });

  it("a phone checked recently (any source, even with no customer) comes back from the stored checks", async () => {
    await prisma.courierScoreCheck.create({
      data: { phone: "01712345686", successRate: 93, cancellationRate: 6, returnRate: 6, deliveredCount: 14, cancelledCount: 1, totalParcels: 15, volumeRange: "10+", fraudReports: 2, doubtfulReports: true, fraudCategories: [{ name: "Fake order", count: 2 }], source: "lead" },
    });
    const res = await withKey(key).post("/api/orders/bulk/courier-score", { phones: ["01712345686"] });
    expect(res.status).toBe(200);
    expect(res.body.scores[0]).toMatchObject({ phone: "01712345686", status: "OK", cached: true, deliveredCount: 14, cancelledCount: 1, returnRate: 6, fraudReports: 2, doubtfulReports: true, fraudCategories: [{ name: "Fake order", count: 2 }] });
    await prisma.courierScoreCheck.deleteMany({ where: { phone: "01712345686" } });
  });

  it("the key sends the price agreed in the chat (free delivery, agreed total)", async () => {
    const res = await withKey(key).post(
      "/api/orders/admin",
      { ...orderBody("01712345683"), freeDelivery: true, finalTotal: 1350, pricingNote: "Agreed in the chat" },
      { "Idempotency-Key": `vitest-chat-${RUN}-3` },
    );
    expect(res.status).toBe(201);
    trackOrder(res.body.order.id);
    expect(Number(res.body.order.total)).toBe(1350);
  });

  it("the key cancels an order the courier does not have yet, and nothing else (2026-12-14)", async () => {
    const created = await withKey(key).post("/api/orders/admin", orderBody("01712345687"), { "Idempotency-Key": `vitest-chat-${RUN}-7` });
    trackOrder(created.body.order.id);
    const id = created.body.order.id as string;
    const customer = { "X-Cancel-Intent": "customer-cancelled" };
    // Another status, even a harmless one, is closed.
    expect((await withKey(key).patch(`/api/orders/${id}/status`, { status: "PROCESSING" }, customer)).status).toBe(403);
    // A cancel that doesn't say the customer cancelled is refused (2026-12-18: the owner also cancels in the app once an
    // order is on the website, and some of those were delivered). The order stays as it was.
    expect((await withKey(key).patch(`/api/orders/${id}/status`, { status: "CANCELLED", note: "Cancelled in the chat app" })).status).toBe(403);
    expect((await prisma.order.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).not.toBe("CANCELLED");
    // A cancel needs its reason, like any cancel.
    expect((await withKey(key).patch(`/api/orders/${id}/status`, { status: "CANCELLED" }, customer)).status).toBe(400);
    const res = await withKey(key).patch(`/api/orders/${id}/status`, { status: "CANCELLED", note: "Customer cancelled in the chat" }, customer);
    expect(res.status).toBe(200);
    expect((await prisma.order.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).toBe("CANCELLED");
    // A parcel the courier has is not cancelled through the key.
    const booked = await withKey(key).post("/api/orders/admin", orderBody("01712345688"), { "Idempotency-Key": `vitest-chat-${RUN}-8` });
    trackOrder(booked.body.order.id);
    await prisma.order.update({ where: { id: booked.body.order.id }, data: { courierConsignmentId: "123456" } });
    expect((await withKey(key).patch(`/api/orders/${booked.body.order.id}/status`, { status: "CANCELLED", note: "x" }, customer)).status).toBe(403);
  });

  it("every other route is closed to a key", async () => {
    expect((await withKey(key).get("/api/orders")).status).toBe(403);
    expect((await withKey(key).get("/api/settings/service-keys")).status).toBe(403);
    expect((await withKey(key).post("/api/settings/service-keys", { name: "vitest x" })).status).toBe(403);
    expect((await withKey(key).patch("/api/orders/anything/status", { status: "CANCELLED" })).status).toBe(403);
    expect((await withKey(key).patch("/api/orders/anything-longer/status", { status: "CANCELLED", note: "x" })).status).toBe(403);
    expect((await withKey(key).get("/api/products/stock-policy")).status).toBe(403);
  });

  it("a wrong key, a key without the prefix, or a revoked key is refused", async () => {
    expect((await withKey("azk_wrongwrongwrongwrongwrongwrongwrongwrongwrong").post("/api/orders/bulk/get", { ids: [] })).status).toBe(401);
    expect((await withKey("not-a-key").post("/api/orders/bulk/get", { ids: [] })).status).toBe(401);
    const second = await owner(ownerAdmin).post("/api/settings/service-keys", { name: `vitest revoked ${RUN}` });
    expect((await withKey(second.body.key).post("/api/orders/bulk/get", { ids: [] })).status).not.toBe(401);
    const revoked = await owner(ownerAdmin).post(`/api/settings/service-keys/${second.body.serviceKey.id}/revoke`);
    expect(revoked.status).toBe(200);
    expect((await withKey(second.body.key).post("/api/orders/bulk/get", { ids: [] })).status).toBe(401);
  });

  it("a key stops working when its owner is deactivated", async () => {
    const created = await owner(ownerAdmin).post("/api/settings/service-keys", { name: `vitest inactive ${RUN}` });
    await prisma.serviceKey.update({ where: { id: created.body.serviceKey.id }, data: { adminId: staffAdmin } });
    await prisma.adminUser.update({ where: { id: staffAdmin }, data: { isActive: false } });
    expect((await withKey(created.body.key).post("/api/orders/bulk/get", { ids: [] })).status).toBe(401);
    await prisma.adminUser.update({ where: { id: staffAdmin }, data: { isActive: true } });
  });
});
