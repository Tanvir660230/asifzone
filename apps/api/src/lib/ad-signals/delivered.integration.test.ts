import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";

const live = vi.hoisted(() => ({ on: false }));
vi.mock("../provider-guard", async (orig) => ({ ...(await orig<typeof import("../provider-guard")>()), liveProvidersEnabled: () => live.on }));

import crypto from "crypto";
import { prisma } from "../../config/prisma";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { createOrder, updateOrderStatus } from "../../modules/orders/order.service";
import { getProviders } from "../../providers/registry";
import { checkout, cleanupFixtures, createStockedProduct, ownerId } from "../../test-fixtures";
import { scrubOldAttribution } from "./attribution";
import { reportGoogleDelivered, reportMetaDelivered, reportTikTokDelivered } from "./delivered";

const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const PRICE = 1200;
const SERVICE_KEY = JSON.stringify({ client_email: "signals@test.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n" });
const CONTEXT = {
  clientIpAddress: "203.0.113.9",
  clientUserAgent: "Mozilla/5.0 (Linux; Android 14)",
  fbp: "fb.1.1733300000000.123456789",
  fbc: "fb.1.1733300000000.IwAR0abc",
  ttclid: "E.C.P.abc123456",
  gclid: "Cj0KCQiA_test_gclid_1",
  visitorId: "visitor-12345678",
};

let variantId: string;
let admin: string;
const orderIds: string[] = [];

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [50], basePrice: PRICE });
  variantId = variants[0]!.id;
  admin = await ownerId();
});

afterEach(() => {
  live.on = false;
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.adSignal.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await cleanupFixtures();
});

async function websiteOrder(context: Record<string, string> = CONTEXT, quantity = 2) {
  const order = await createOrder(checkout([{ variantId, quantity }], { customerPhone: "01712345678", customerEmail: "Rahim.Uddin+eid@Gmail.com" }), null, { metaContext: context });
  orderIds.push(order.id);
  return order;
}

async function deliver(orderId: string, to: "DELIVERED" | "PARTIALLY_DELIVERED" = "DELIVERED") {
  for (const s of ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"] as const) await updateOrderStatus(orderId, { status: s }, admin);
  await prisma.order.update({ where: { id: orderId }, data: { courierConsignmentId: `C-${orderId}`, courierBookedAt: new Date(), courierStatus: "delivered" } });
  await updateOrderStatus(orderId, { status: to }, admin);
}

/** All three platforms connected (test mode), with live sends allowed. */
function connectAll() {
  live.on = true;
  return overrideIntegrationsForTests({
    META_PIXEL_ID: "1234567890",
    META_ACCESS_TOKEN: "meta-token",
    META_TEST_EVENT_CODE: "TEST1",
    TIKTOK_PIXEL_ID: "CPIXEL123",
    TIKTOK_ACCESS_TOKEN: "tt-token",
    TIKTOK_TEST_EVENT_CODE: "TEST2",
    GOOGLE_ADS_CUSTOMER_ID: "123-456-7890",
    GOOGLE_ADS_DELIVERED_CONVERSION_ACTION_ID: "987654321",
    GOOGLE_DATA_MANAGER_KEY: SERVICE_KEY,
  });
}

describe("order attribution", () => {
  it("keeps the ad click with a website order, in the order's transaction", async () => {
    const order = await websiteOrder();
    const row = await prisma.orderAttribution.findUniqueOrThrow({ where: { orderId: order.id } });
    expect(row).toMatchObject({ fbc: CONTEXT.fbc, ttclid: CONTEXT.ttclid, gclid: CONTEXT.gclid, clientIp: CONTEXT.clientIpAddress, adConsent: true });
  });

  it("keeps nothing for an order without a browser behind it", async () => {
    const order = await createOrder(checkout([{ variantId, quantity: 1 }], { customerPhone: "01712345678" }), null);
    orderIds.push(order.id);
    expect(await prisma.orderAttribution.findUnique({ where: { orderId: order.id } })).toBeNull();
  });

  it("marks no consent when only IP and user agent came (no ad cookie was allowed)", async () => {
    const order = await websiteOrder({ clientIpAddress: "203.0.113.9", clientUserAgent: "Mozilla/5.0" });
    expect((await prisma.orderAttribution.findUniqueOrThrow({ where: { orderId: order.id } })).adConsent).toBe(false);
  });

  it("wipes IP and user agent after 90 days, keeping the click ids", async () => {
    const order = await websiteOrder();
    await prisma.orderAttribution.update({ where: { orderId: order.id }, data: { createdAt: new Date(Date.now() - 91 * 86_400_000) } });
    expect(await scrubOldAttribution()).toBeGreaterThanOrEqual(1);
    const row = await prisma.orderAttribution.findUniqueOrThrow({ where: { orderId: order.id } });
    expect(row).toMatchObject({ clientIp: null, userAgent: null, gclid: CONTEXT.gclid });
    expect(row.identityScrubbedAt).not.toBeNull();
  });
});

describe("delivered purchase intents", () => {
  it("queues one intent per connected platform when a parcel is delivered, and none before", async () => {
    const restore = connectAll();
    try {
      const order = await websiteOrder();
      const intents = () => prisma.outboxEvent.findMany({ where: { aggregateId: order.id, consumer: { endsWith: "-delivered" } }, select: { consumer: true, eventKey: true } });
      for (const s of ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"] as const) await updateOrderStatus(order.id, { status: s }, admin);
      expect(await intents()).toEqual([]);
      await prisma.order.update({ where: { id: order.id }, data: { courierConsignmentId: `C-${order.id}`, courierBookedAt: new Date() } });
      await updateOrderStatus(order.id, { status: "DELIVERED" }, admin);
      const queued = await intents();
      expect(queued.map((i) => i.consumer).sort()).toEqual(["google-ads-delivered", "meta-capi-delivered", "tiktok-events-delivered"]);
      expect(new Set(queued.map((i) => i.eventKey))).toEqual(new Set([`delivered:${order.id}`]));
    } finally {
      restore();
    }
  });

  it("queues nothing when no platform is connected", async () => {
    const order = await websiteOrder();
    await deliver(order.id);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: order.id, consumer: { endsWith: "-delivered" } } })).toBe(0);
  });
});

describe("delivered purchase sends", () => {
  it("Meta: a DeliveredPurchase at the delivery moment, with the kept value and the stored click", async () => {
    const restore = connectAll();
    try {
      const order = await websiteOrder();
      await deliver(order.id);
      const send = vi.spyOn(getProviders().serverEvents, "send").mockResolvedValue({ eventsReceived: 1 });
      const before = Math.floor(Date.now() / 1000);
      expect(await reportMetaDelivered(order.id)).toBe("sent");
      const event = send.mock.calls[0]![0];
      expect(event).toMatchObject({
        event_name: "DeliveredPurchase",
        event_id: `delivered_${order.orderNumber}`,
        action_source: "website",
        user_data: { fbc: CONTEXT.fbc, fbp: CONTEXT.fbp, client_ip_address: CONTEXT.clientIpAddress, ph: [sha("8801712345678")] },
        custom_data: { value: Number(order.total), order_id: order.orderNumber, content_ids: [variantId] },
      });
      expect(event.event_time).toBeGreaterThanOrEqual(before);
      expect(await prisma.adSignal.findFirstOrThrow({ where: { orderId: order.id, platform: "META" } })).toMatchObject({ status: "SENT", reason: "test event" });
    } finally {
      restore();
    }
  });

  it("Google: the gclid, hashed Google-normalized email and E.164 phone, order number as transaction id", async () => {
    const restore = connectAll();
    try {
      const order = await websiteOrder();
      await deliver(order.id);
      const send = vi.spyOn(getProviders().googleConversions, "send").mockResolvedValue({ requestId: "r1", validateOnly: true });
      expect(await reportGoogleDelivered(order.id)).toBe("sent");
      expect(send.mock.calls[0]![0]).toMatchObject({
        transactionId: order.orderNumber,
        eventSource: "WEB",
        conversionValue: Number(order.total),
        currency: "BDT",
        adIdentifiers: { gclid: CONTEXT.gclid, landingPageDeviceInfo: { ipAddress: CONTEXT.clientIpAddress } },
        userData: { userIdentifiers: [{ emailAddress: sha("rahimuddin@gmail.com") }, { phoneNumber: sha("+8801712345678") }] },
        consent: { adUserData: "CONSENT_GRANTED" },
      });
      expect(await prisma.adSignal.findFirstOrThrow({ where: { orderId: order.id, platform: "GOOGLE" } })).toMatchObject({ status: "SENT", reason: "validate only (not production)" });
    } finally {
      restore();
    }
  });

  it("partial delivery reports only what the customer kept", async () => {
    const restore = connectAll();
    try {
      const order = await websiteOrder(CONTEXT, 2);
      await deliver(order.id, "PARTIALLY_DELIVERED");
      await prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { returnedQuantity: 1 } });
      const send = vi.spyOn(getProviders().tiktokServerEvents, "send").mockResolvedValue();
      expect(await reportTikTokDelivered(order.id)).toBe("sent");
      expect(send.mock.calls[0]![0].properties).toMatchObject({ value: PRICE, contents: [{ content_id: variantId, quantity: 1, price: PRICE }] });
    } finally {
      restore();
    }
  });

  it("skips a phone order and logs why", async () => {
    const restore = connectAll();
    try {
      const order = await createOrder(checkout([{ variantId, quantity: 1 }], { customerPhone: "01712345678" }), null);
      orderIds.push(order.id);
      await deliver(order.id);
      const send = vi.spyOn(getProviders().serverEvents, "send");
      expect(await reportMetaDelivered(order.id)).toBe("skipped");
      expect(send).not.toHaveBeenCalled();
      expect(await prisma.adSignal.findFirstOrThrow({ where: { orderId: order.id, platform: "META" } })).toMatchObject({ status: "SKIPPED", reason: "not a website order" });
    } finally {
      restore();
    }
  });

  it("logs a failure and lets the outbox retry it", async () => {
    const restore = connectAll();
    try {
      const order = await websiteOrder();
      await deliver(order.id);
      vi.spyOn(getProviders().serverEvents, "send").mockRejectedValue(new Error("socket hang up"));
      await expect(reportMetaDelivered(order.id)).rejects.toThrow("socket hang up");
      expect(await prisma.adSignal.findFirstOrThrow({ where: { orderId: order.id, platform: "META" } })).toMatchObject({ status: "FAILED", reason: "socket hang up", attempts: 1 });
    } finally {
      restore();
    }
  });
});
