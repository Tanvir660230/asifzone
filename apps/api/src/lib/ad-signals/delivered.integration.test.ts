import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";

const live = vi.hoisted(() => ({ on: false }));
vi.mock("../provider-guard", async (orig) => ({ ...(await orig<typeof import("../provider-guard")>()), liveProvidersEnabled: () => live.on }));

import crypto from "crypto";
import { prisma } from "../../config/prisma";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { createOrder, updateOrderStatus } from "../../modules/orders/order.service";
import { getProviders } from "../../providers/registry";
import { checkout, cleanupFixtures, createStockedProduct, ownerId } from "../../test-fixtures";
import type { MetaRequestContext } from "../meta/capi";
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

async function websiteOrder(context: MetaRequestContext = CONTEXT, quantity = 2) {
  const order = await createOrder(checkout([{ variantId, quantity }], { customerPhone: "01712345678", customerEmail: "Rahim.Uddin+eid@Gmail.com" }), null, { metaContext: context });
  orderIds.push(order.id);
  return order;
}

async function deliver(orderId: string, to: "DELIVERED" | "PARTIALLY_DELIVERED" = "DELIVERED") {
  for (const s of ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"] as const) await updateOrderStatus(orderId, { status: s }, admin);
  await prisma.order.update({ where: { id: orderId }, data: { courierConsignmentId: `C-${orderId}`, courierBookedAt: new Date(), courierStatus: "delivered" } });
  await updateOrderStatus(orderId, { status: to }, admin);
}

/** All three platforms connected, with live sends allowed. `testMode` sets Meta's and TikTok's test event codes. */
function connectAll({ testMode = true } = {}) {
  live.on = true;
  return overrideIntegrationsForTests({
    META_PIXEL_ID: "1234567890",
    META_ACCESS_TOKEN: "meta-token",
    META_TEST_EVENT_CODE: testMode ? "TEST1" : "",
    TIKTOK_PIXEL_ID: "CPIXEL123",
    TIKTOK_ACCESS_TOKEN: "tt-token",
    TIKTOK_TEST_EVENT_CODE: testMode ? "TEST2" : "",
    GOOGLE_ADS_CUSTOMER_ID: "123-456-7890",
    GOOGLE_ADS_DELIVERED_CONVERSION_ACTION_ID: "987654321",
    GOOGLE_DATA_MANAGER_KEY: SERVICE_KEY,
  });
}

async function withAll<T>(fn: () => Promise<T>, options?: { testMode?: boolean }): Promise<T> {
  const restore = connectAll(options);
  try {
    return await fn();
  } finally {
    restore();
  }
}

const ledger = (orderId: string, platform: "META" | "TIKTOK" | "GOOGLE") => prisma.adSignal.findUnique({ where: { orderId_platform_kind: { orderId, platform, kind: "DELIVERED" } } });
const deliveredIntents = (orderId: string) => prisma.outboxEvent.findMany({ where: { aggregateId: orderId, consumer: { endsWith: "-delivered" } }, select: { consumer: true, eventKey: true, payload: true } });

describe("order attribution", () => {
  it("keeps the ad click with a website order, in the order's transaction", async () => {
    const order = await websiteOrder();
    const row = await prisma.orderAttribution.findUniqueOrThrow({ where: { orderId: order.id } });
    expect(row).toMatchObject({ consent: "GRANTED", fbc: CONTEXT.fbc, ttclid: CONTEXT.ttclid, gclid: CONTEXT.gclid, clientIp: CONTEXT.clientIpAddress });
  });

  it("keeps nothing for an order without a browser behind it", async () => {
    const order = await createOrder(checkout([{ variantId, quantity: 1 }], { customerPhone: "01712345678" }), null);
    orderIds.push(order.id);
    expect(await prisma.orderAttribution.findUnique({ where: { orderId: order.id } })).toBeNull();
  });

  it("keeps only the decision when the shopper declined ad tracking — no ids, IP or user agent", async () => {
    const order = await websiteOrder({ ...CONTEXT, adConsent: "denied" });
    expect(await prisma.orderAttribution.findUniqueOrThrow({ where: { orderId: order.id } })).toMatchObject({
      consent: "DENIED",
      visitorId: CONTEXT.visitorId,
      fbc: null,
      gclid: null,
      clientIp: null,
      userAgent: null,
    });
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
  it("queues one intent per connected platform when a parcel is delivered, carrying the delivery moment", () =>
    withAll(async () => {
      const order = await websiteOrder();
      for (const s of ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"] as const) await updateOrderStatus(order.id, { status: s }, admin);
      expect(await deliveredIntents(order.id)).toEqual([]);
      await prisma.order.update({ where: { id: order.id }, data: { courierConsignmentId: `C-${order.id}`, courierBookedAt: new Date() } });
      const before = Date.now();
      await updateOrderStatus(order.id, { status: "DELIVERED" }, admin);
      const queued = await deliveredIntents(order.id);
      expect(queued.map((i) => i.consumer).sort()).toEqual(["google-ads-delivered", "meta-capi-delivered", "tiktok-events-delivered"]);
      expect(new Set(queued.map((i) => i.eventKey))).toEqual(new Set([`delivered:${order.id}`]));
      const deliveredAt = new Date((queued[0]!.payload as { deliveredAt: string }).deliveredAt).getTime();
      expect(deliveredAt).toBeGreaterThanOrEqual(before - 1000);
    }));

  it("queues nothing for a shopper who declined ad tracking, or when no platform is connected", async () => {
    const declined = await withAll(async () => {
      const order = await websiteOrder({ ...CONTEXT, adConsent: "denied" });
      await deliver(order.id);
      return order;
    });
    expect(await deliveredIntents(declined.id)).toEqual([]);
    const unconnected = await websiteOrder();
    await deliver(unconnected.id);
    expect(await deliveredIntents(unconnected.id)).toEqual([]);
  });
});

describe("delivered purchase sends", () => {
  it("Meta: a DeliveredPurchase timed at the delivery, from the stored click; a test send is marked as such", () =>
    withAll(async () => {
      const order = await websiteOrder();
      await deliver(order.id);
      const deliveredAt = new Date(Date.now() - 2 * 3_600_000);
      const send = vi.spyOn(getProviders().serverEvents, "send").mockResolvedValue({ eventsReceived: 1 });
      expect(await reportMetaDelivered({ orderId: order.id, deliveredAt: deliveredAt.toISOString() })).toBe("sent");
      expect(send.mock.calls[0]![0]).toMatchObject({
        event_name: "DeliveredPurchase",
        event_time: Math.floor(deliveredAt.getTime() / 1000),
        event_id: `delivered_${order.orderNumber}`,
        user_data: { fbc: CONTEXT.fbc, fbp: CONTEXT.fbp, client_ip_address: CONTEXT.clientIpAddress, ph: [sha("8801712345678")] },
        custom_data: { value: Number(order.total), order_id: order.orderNumber, content_ids: [variantId] },
      });
      expect(await ledger(order.id, "META")).toMatchObject({ status: "SENT", test: true, occurredAt: deliveredAt });
    }));

  it("an intent without a delivery time takes it from the order's history", () =>
    withAll(async () => {
      const order = await websiteOrder();
      await deliver(order.id);
      const history = await prisma.orderStatusHistory.findFirstOrThrow({ where: { orderId: order.id, status: "DELIVERED" } });
      const send = vi.spyOn(getProviders().tiktokServerEvents, "send").mockResolvedValue();
      await reportTikTokDelivered({ orderId: order.id });
      expect(send.mock.calls[0]![0].event_time).toBe(Math.floor(history.createdAt.getTime() / 1000));
    }));

  it("Google: click id, hashed Google-normalized email and E.164 phone, Google's request id kept", () =>
    withAll(async () => {
      const order = await websiteOrder();
      await deliver(order.id);
      const send = vi.spyOn(getProviders().googleConversions, "send").mockResolvedValue({ requestId: "req-1", validateOnly: true });
      expect(await reportGoogleDelivered({ orderId: order.id })).toBe("sent");
      expect(send.mock.calls[0]![0]).toMatchObject({
        transactionId: order.orderNumber,
        conversionValue: Number(order.total),
        currency: "BDT",
        adIdentifiers: { gclid: CONTEXT.gclid },
        userData: { userIdentifiers: [{ emailAddress: sha("rahimuddin@gmail.com") }, { phoneNumber: sha("+8801712345678") }] },
        consent: { adUserData: "CONSENT_GRANTED" },
      });
      expect(await ledger(order.id, "GOOGLE")).toMatchObject({ status: "SENT", test: true, providerRef: "req-1" });
    }));

  it("partial delivery reports only what the customer kept", () =>
    withAll(async () => {
      const order = await websiteOrder(CONTEXT, 2);
      await deliver(order.id, "PARTIALLY_DELIVERED");
      await prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { returnedQuantity: 1 } });
      const send = vi.spyOn(getProviders().tiktokServerEvents, "send").mockResolvedValue();
      expect(await reportTikTokDelivered({ orderId: order.id })).toBe("sent");
      expect(send.mock.calls[0]![0].properties).toMatchObject({ value: PRICE, contents: [{ content_id: variantId, quantity: 1, price: PRICE }] });
    }));

  it("the ledger: a real send is final, a test send is not", () =>
    withAll(
      async () => {
        const order = await websiteOrder();
        await deliver(order.id);
        await prisma.adSignal.create({ data: { orderId: order.id, platform: "TIKTOK", kind: "DELIVERED", status: "SENT", test: true, attempts: 1 } });
        const send = vi.spyOn(getProviders().tiktokServerEvents, "send").mockResolvedValue();
        expect(await reportTikTokDelivered({ orderId: order.id })).toBe("sent");
        expect(await ledger(order.id, "TIKTOK")).toMatchObject({ status: "SENT", test: false, attempts: 2 });
        expect(await reportTikTokDelivered({ orderId: order.id })).toBe("skipped");
        expect(send).toHaveBeenCalledTimes(1);
        expect(await ledger(order.id, "TIKTOK")).toMatchObject({ status: "SENT", attempts: 2 });
      },
      { testMode: false },
    ));

  it("Meta: a delivery older than Meta's 7-day limit is skipped, not failed", () =>
    withAll(async () => {
      const order = await websiteOrder();
      await deliver(order.id);
      const send = vi.spyOn(getProviders().serverEvents, "send");
      const old = new Date(Date.now() - 8 * 86_400_000).toISOString();
      expect(await reportMetaDelivered({ orderId: order.id, deliveredAt: old })).toBe("skipped");
      expect(send).not.toHaveBeenCalled();
      expect(await ledger(order.id, "META")).toMatchObject({ status: "SKIPPED", reason: "delivered more than 7 days ago (Meta's limit)" });
    }));

  it("sends nothing for a phone order, or for a shopper who declined", () =>
    withAll(async () => {
      const phone = await createOrder(checkout([{ variantId, quantity: 1 }], { customerPhone: "01712345678" }), null);
      orderIds.push(phone.id);
      await deliver(phone.id);
      const declined = await websiteOrder({ ...CONTEXT, adConsent: "denied" });
      await deliver(declined.id);
      const send = vi.spyOn(getProviders().serverEvents, "send");
      expect(await reportMetaDelivered({ orderId: phone.id })).toBe("skipped");
      expect(await reportMetaDelivered({ orderId: declined.id })).toBe("skipped");
      expect(send).not.toHaveBeenCalled();
      expect(await ledger(phone.id, "META")).toBeNull();
      expect(await ledger(declined.id, "META")).toMatchObject({ status: "SKIPPED", reason: "shopper did not allow ad tracking" });
    }));

  it("logs a failure and lets the outbox retry it", () =>
    withAll(async () => {
      const order = await websiteOrder();
      await deliver(order.id);
      vi.spyOn(getProviders().serverEvents, "send").mockRejectedValue(new Error("socket hang up"));
      await expect(reportMetaDelivered({ orderId: order.id })).rejects.toThrow("socket hang up");
      expect(await ledger(order.id, "META")).toMatchObject({ status: "FAILED", reason: "socket hang up", attempts: 1 });
    }));
});
