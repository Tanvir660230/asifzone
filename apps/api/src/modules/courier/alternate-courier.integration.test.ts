import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { alternatePlaceOptions, bookOrderWithAlternate, refreshSteadfastStatus, syncPendingCourierStatuses } from "./courier.service";

// ERP redesign 2026-12-17: Pathao and RedX beside Steadfast. A booking with them takes the same guards and the same
// after-booking steps as a Steadfast one; the order's carrier then decides which courier its status is asked of.

const realFetch = globalThis.fetch;
let restore: () => void = () => {};
const calls: string[] = [];
let redxStatus = "ready-for-delivery";
let seq = Math.floor(Date.now() / 1000);

beforeAll(() => {
  restore = overrideIntegrationsForTests({
    REDX_API_TOKEN: "redx-test-token",
    REDX_LIVE: "false",
    PATHAO_CLIENT_ID: "",
    STEADFAST_API_KEY: "test-key",
    STEADFAST_SECRET_KEY: "test-secret",
    STEADFAST_BASE_URL: "https://steadfast.invalid/api/v1",
  });
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("steadfast.invalid")) {
      calls.push(`steadfast ${url}`);
      return new Response(JSON.stringify({ status: 200, delivery_status: "pending" }), { status: 200 });
    }
    if (!url.startsWith("https://sandbox.redx.com.bd/")) return realFetch(input as string, init);
    calls.push(`redx ${init?.method ?? "GET"} ${url}`);
    expect(new Headers(init?.headers).get("API-ACCESS-TOKEN")).toBe("Bearer redx-test-token");
    if (url.endsWith("/areas")) return new Response(JSON.stringify({ areas: [{ id: 11, name: "Dhanmondi" }, { id: 12, name: "Mirpur" }, { id: 13, name: "Mirpur 10" }] }), { status: 200 });
    if (url.endsWith("/parcel") && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      expect(body).toMatchObject({ delivery_area_id: 12, delivery_area: "Mirpur" });
      return new Response(JSON.stringify({ tracking_id: `RX${++seq}` }), { status: 201 });
    }
    if (url.includes("/parcel/info/")) return new Response(JSON.stringify({ parcel: { status: redxStatus } }), { status: 200 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  restore();
  await cleanupFixtures();
});

async function newOrder() {
  const { variants } = await createStockedProduct({ stocks: [10] });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
  await prisma.order.update({ where: { id: order.id }, data: { shippingArea: "Mirpur", shippingDistrict: "Dhaka" } });
  return order;
}

describe("Pathao and RedX beside Steadfast", () => {
  it("offers RedX's own areas with the order's thana first, and says Pathao is not set up", async () => {
    const order = await newOrder();
    const redx = await alternatePlaceOptions(order.id, "redx");
    expect(redx.configured).toBe(true);
    expect(redx.suggested.areaId).toBe(12);
    expect(redx.areas.map((a) => a.id).slice(0, 2)).toEqual([12, 13]);
    const pathao = await alternatePlaceOptions(order.id, "pathao");
    expect(pathao).toMatchObject({ configured: false, cities: [], zones: [], areas: [] });
    await expect(bookOrderWithAlternate(order.id, "pathao", { cityId: 1, zoneId: 2 })).rejects.toThrow(/Pathao is not set up/);
  });

  it("books with RedX like a Steadfast booking (carrier, tracking, Processing), then asks RedX — not Steadfast — for its status", async () => {
    const order = await newOrder();
    const booked = await bookOrderWithAlternate(order.id, "redx", { areaId: 12, areaName: "Mirpur" });
    expect(booked).toMatchObject({ carrier: "RedX", status: "PROCESSING", courierStatus: "pending" });
    expect(booked.courierConsignmentId).toMatch(/^RX\d+$/);
    expect(booked.courierTrackingLink).toContain("redx.com.bd/track-parcel/?trackingId=");
    await expect(bookOrderWithAlternate(order.id, "redx", { areaId: 12 })).rejects.toThrow(/already booked/);

    calls.length = 0;
    redxStatus = "delivered";
    const refreshed = await refreshSteadfastStatus(order.id);
    expect(refreshed.courierStatus).toBe("delivered");
    expect(calls.some((c) => c.startsWith("steadfast"))).toBe(false);
    expect(calls.some((c) => c.includes(`/parcel/info/${booked.courierConsignmentId}`))).toBe(true);
  });

  it("the status sweep asks each parcel's own courier", async () => {
    const order = await newOrder();
    const booked = await bookOrderWithAlternate(order.id, "redx", { areaId: 12, areaName: "Mirpur" });
    await prisma.order.update({ where: { id: order.id }, data: { courierNextPollAt: null } });
    calls.length = 0;
    redxStatus = "agent-hold";
    await syncPendingCourierStatuses({ orderIds: [order.id] });
    expect(calls.some((c) => c.includes(`/parcel/info/${booked.courierConsignmentId}`))).toBe(true);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).courierStatus).toBe("hold");
  });

  it("a booking RedX doesn't answer keeps the claim (no second parcel)", async () => {
    const order = await newOrder();
    const before = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (String(input).endsWith("/parcel") && init?.method === "POST") throw new Error("socket hang up");
      return before(input as string, init);
    }) as typeof fetch;
    try {
      await expect(bookOrderWithAlternate(order.id, "redx", { areaId: 12, areaName: "Mirpur" })).rejects.toThrow(/did not answer/);
    } finally {
      globalThis.fetch = before;
    }
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.courierConsignmentId).toBeNull();
    await expect(bookOrderWithAlternate(order.id, "redx", { areaId: 12, areaName: "Mirpur" })).rejects.toThrow(/no answer|in progress/);
  });
});
