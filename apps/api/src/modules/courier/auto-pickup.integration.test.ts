import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

// Steadfast's API is replaced: pickup requests are only recorded; nothing reaches Steadfast.
const courier = vi.hoisted(() => ({ pickups: [] as Array<{ estimatedQty: number; addressId?: number | null; note?: string | null }>, refuse: "" }));
vi.mock("../../providers/courier/steadfast", async (original) => ({
  ...(await original<typeof import("../../providers/courier/steadfast")>()),
  getSteadfastFraudCheck: vi.fn(async () => {
    throw new Error("no courier in tests");
  }),
  createSteadfastPickupRequest: vi.fn(async (input: { estimatedQty: number; addressId?: number | null; note?: string | null }) => {
    if (courier.refuse) throw new Error(courier.refuse);
    courier.pickups.push(input);
    return { data: { id: 9, pickup_location: "Test place" } };
  }),
}));
import { prisma } from "../../config/prisma";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { AUTO_PICKUP_NOTICE, autoPickupSettings, parcelsWaitingForPickup, runAutoPickup } from "./auto-pickup.service";
import { savePickupSettings } from "./courier-desk.service";

// Store time is Asia/Dhaka (UTC+6): 10:05 UTC is 16:05. 2026-12-21 is a Monday.
const at = (hhmmUtc: string, day = "2026-12-21") => new Date(`${day}T${hhmmUtc}:00Z`);
let seq = Math.floor(Date.now() / 1000) * 1000 + 700;
let restore: () => void = () => {};
let before = 0;

async function bookedParcel(now: Date) {
  const { variants } = await createStockedProduct({ stocks: [5], basePrice: 900 });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
  await prisma.order.update({ where: { id: order.id }, data: { courierConsignmentId: String(++seq), courierStatus: "in_review", courierBookedAt: new Date(now.getTime() - 3_600_000) } });
  return order;
}
const notices = () => prisma.notification.findMany({ where: { type: AUTO_PICKUP_NOTICE }, orderBy: { createdAt: "asc" } });
const settings = (values: Record<string, string>) => {
  restore();
  restore = overrideIntegrationsForTests({ STEADFAST_AUTO_PICKUP: "on", ...values });
};

let placeBefore: Awaited<ReturnType<typeof prisma.storeSetting.findFirst>> = null;
beforeAll(async () => {
  placeBefore = await prisma.storeSetting.findFirst();
  await savePickupSettings({ address: "Test place, Demra", phone: "01700000000", stationId: 1, stationName: "Demra", addressId: 77 });
});
beforeEach(async () => {
  courier.pickups.length = 0;
  courier.refuse = "";
  await prisma.notification.deleteMany({ where: { type: AUTO_PICKUP_NOTICE } });
  // Other suites' orders may be waiting too: every count below is measured from here.
  before = await parcelsWaitingForPickup(at("10:05"));
  settings({});
});
afterAll(async () => {
  restore();
  if (placeBefore) {
    const { steadfastPickupAddress, steadfastPickupPhone, steadfastPickupStationId, steadfastPickupStationName, steadfastPickupAddressId } = placeBefore;
    await prisma.storeSetting.update({ where: { id: placeBefore.id }, data: { steadfastPickupAddress, steadfastPickupPhone, steadfastPickupStationId, steadfastPickupStationName, steadfastPickupAddressId } });
  }
  await prisma.notification.deleteMany({ where: { type: AUTO_PICKUP_NOTICE } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("the daily automatic pickup", () => {
  it("reads its settings: 4 pm every day unless told otherwise", () => {
    expect(autoPickupSettings()).toMatchObject({ on: true, time: 16 * 60, days: [0, 1, 2, 3, 4, 5, 6], minParcels: 1, note: null });
    settings({ STEADFAST_AUTO_PICKUP_TIME: "2:30 pm", STEADFAST_AUTO_PICKUP_DAYS: "Sat, Sun, Mon", STEADFAST_AUTO_PICKUP_MIN: "3", STEADFAST_AUTO_PICKUP_NOTE: " Come before 5 " });
    expect(autoPickupSettings()).toMatchObject({ time: 14 * 60 + 30, days: [0, 1, 6], minParcels: 3, note: "Come before 5" });
    settings({ STEADFAST_AUTO_PICKUP: "off" });
    expect(autoPickupSettings().on).toBe(false);
  });

  it("sends nothing while it is off, on a day left out, after the window, or with too few parcels", async () => {
    await bookedParcel(at("10:05"));
    settings({ STEADFAST_AUTO_PICKUP: "off" });
    expect(await runAutoPickup(at("10:05"))).toBe("off");
    settings({ STEADFAST_AUTO_PICKUP_DAYS: "sat sun" });
    expect(await runAutoPickup(at("10:05"))).toBe("not-today");
    settings({});
    expect(await runAutoPickup(at("12:30"))).toBe("not-time");
    settings({ STEADFAST_AUTO_PICKUP_MIN: String(before + 5) });
    expect(await runAutoPickup(at("10:05"))).toBe("too-few");
    expect(courier.pickups).toEqual([]);
    expect(await notices()).toEqual([]);
  });

  it("says so on the bell when Steadfast refuses, and does not keep trying that day", async () => {
    await bookedParcel(at("10:05"));
    courier.refuse = "Steadfast is busy";
    expect(await runAutoPickup(at("10:05"))).toBe("refused");
    const [notice] = await notices();
    expect(notice!.title).toBe("Today's automatic pickup was not sent");
    expect(notice!.body).toContain("Steadfast is busy");
    courier.refuse = "";
    expect(await runAutoPickup(at("10:10"))).toBe("done-today");
    expect(courier.pickups).toEqual([]);
  });

  it("without the Steadfast address ID it asks nothing and says what to add", async () => {
    await bookedParcel(at("10:05"));
    await savePickupSettings({ address: "Test place, Demra", phone: "01700000000", stationId: 1, stationName: "Demra" });
    try {
      expect(await runAutoPickup(at("10:05"))).toBe("refused");
      expect(courier.pickups).toEqual([]);
      const [notice] = await notices();
      expect(notice!.body).toContain("Steadfast needs your pickup address ID");
    } finally {
      await savePickupSettings({ address: "Test place, Demra", phone: "01700000000", stationId: 1, stationName: "Demra", addressId: 77 });
    }
  });

  it("asks once at the set time for the parcels that are waiting, and never twice in a day", async () => {
    await bookedParcel(at("10:05"));
    await bookedParcel(at("10:05"));

    expect(await runAutoPickup(at("09:30"))).toBe("not-time");
    expect(courier.pickups).toEqual([]);

    expect(await runAutoPickup(at("10:05"))).toBe("requested");
    expect(courier.pickups).toHaveLength(1);
    expect(courier.pickups[0]!.estimatedQty).toBe(before + 2);
    expect(courier.pickups[0]!.addressId).toBe(77);
    const [notice] = await notices();
    expect(notice!.title).toBe(`Pickup asked from Steadfast for ${before + 2} parcels`);

    expect(await runAutoPickup(at("10:10"))).toBe("done-today");
    expect(courier.pickups).toHaveLength(1);
  });
});
