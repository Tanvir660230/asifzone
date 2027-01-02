import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { businessDate, placeOrderHoldSchema, scheduleBucket, scheduleSendDay, shiftDay } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { getTimezone } from "../../domain/config/commerce-settings";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { getReasonLists, updateReasonList } from "../reason-lists/reason-lists.service";
import { endOrderHold, placeOrderHold, rescheduleOrderHold } from "./order-hold.service";
import { listScheduledOrders, scheduledDueToday } from "./order-schedule.service";
import { getOrderStats, updateOrderStatus } from "./order.service";

// Scheduled orders (owner 2026-12-02): the customer wants it on a day. The order waits (a hold) until its send morning —
// the day less the delivery time, inside Dhaka 1 day, outside 2 — at 09:00 store time, then it is called and sent. It has
// its own Scheduled tab (sorted by send day), leaves the Pending / Confirmed counts, and is announced in the morning.

let owner = "";
let tz = "";
let today = "";

beforeAll(async () => {
  owner = await ownerId();
  tz = await getTimezone();
  today = businessDate(new Date(), tz);
});
afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

async function newOrder(district = "Dhaka") {
  const { variants } = await createStockedProduct({ stocks: [5], basePrice: 900 });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
  if (district !== "Dhaka") await prisma.order.update({ where: { id: order.id }, data: { shippingDistrict: district } });
  return order;
}
const storeHour = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(d)) % 24;

describe("the schedule rules", () => {
  it("sends a day ahead inside Dhaka and two outside, never before today", () => {
    expect(scheduleSendDay("2026-12-14", "Dhaka", "2026-12-02")).toBe("2026-12-13");
    expect(scheduleSendDay("2026-12-14", "Chattogram", "2026-12-02")).toBe("2026-12-12");
    expect(scheduleSendDay("2026-12-03", "Sylhet", "2026-12-02")).toBe("2026-12-02");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("buckets by send day", () => {
    expect(scheduleBucket("2026-12-01", "2026-12-02")).toBe("overdue");
    expect(scheduleBucket("2026-12-02", "2026-12-02")).toBe("today");
    expect(scheduleBucket("2026-12-03", "2026-12-02")).toBe("tomorrow");
    expect(scheduleBucket("2026-12-08", "2026-12-02")).toBe("week");
    expect(scheduleBucket("2026-12-09", "2026-12-02")).toBe("later");
  });

  it("a hold takes either a time or the day the customer wants it, not both", () => {
    expect(placeOrderHoldSchema.safeParse({ reason: "ON_A_DATE", deliverOn: "2026-12-14" }).success).toBe(true);
    expect(placeOrderHoldSchema.safeParse({ reason: "ON_A_DATE" }).success).toBe(false);
    expect(placeOrderHoldSchema.safeParse({ reason: "ON_A_DATE", deliverOn: "2026-12-14", until: new Date() }).success).toBe(false);
  });
});

describe("scheduling an order", () => {
  it("comes back at 09:00 on the send morning, with the wanted day kept; ending the hold clears it", async () => {
    const order = await newOrder("Chattogram");
    const deliverOn = shiftDay(today, 6);
    const held = await placeOrderHold(order.id, { reason: "ON_A_DATE", deliverOn }, owner);
    expect(businessDate(new Date(held.holdUntil!), tz)).toBe(shiftDay(today, 4)); // outside Dhaka: 2 days before
    expect(storeHour(new Date(held.holdUntil!))).toBe(9);
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.holdDeliverOn?.toISOString().slice(0, 10)).toBe(deliverOn);
    expect((await prisma.orderHold.findFirstOrThrow({ where: { orderId: order.id } })).deliverOn?.toISOString().slice(0, 10)).toBe(deliverOn);
    expect(row.followUpAt?.getTime()).toBe(row.holdUntil?.getTime()); // a pending order is a due callback then

    await endOrderHold(order.id, owner);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ holdUntil: null, holdDeliverOn: null });
  });

  it("wanted tomorrow outside Dhaka is due at once (send today); a day in the past is refused", async () => {
    const order = await newOrder("Sylhet");
    const before = Date.now();
    const held = await placeOrderHold(order.id, { reason: "ON_A_DATE", deliverOn: shiftDay(today, 1) }, owner);
    // send day is today: before 09:00 store time it waits for this morning's send, after that it comes back at once
    const until = new Date(held.holdUntil!);
    expect(businessDate(until, tz)).toBe(today);
    if (storeHour(new Date(before)) >= 9) expect(until.getTime()).toBeLessThan(before + 5 * 60_000);
    else expect(storeHour(until)).toBe(9);
    const late = await newOrder();
    await expect(placeOrderHold(late.id, { reason: "ON_A_DATE", deliverOn: shiftDay(today, -1) }, owner)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("over the 30-day limit is refused", async () => {
    const order = await newOrder();
    await expect(placeOrderHold(order.id, { reason: "ON_A_DATE", deliverOn: shiftDay(today, 40) }, owner)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("changing the day (owner 2026-12-02 review: a date change must not count as another hold)", () => {
  it("moves the same hold to the new send morning, keeps the hold count, and works past the hold limit", async () => {
    const order = await newOrder("Chattogram");
    await placeOrderHold(order.id, { reason: "ON_A_DATE", deliverOn: shiftDay(today, 5) }, owner);
    const first = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    for (const days of [8, 6, 9]) {
      const moved = await rescheduleOrderHold(order.id, { deliverOn: shiftDay(today, days) }, owner);
      expect(businessDate(new Date(moved.holdUntil!), tz)).toBe(shiftDay(today, days - 2));
    }
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.holdCount).toBe(first.holdCount); // still one hold
    expect(row.holdDeliverOn?.toISOString().slice(0, 10)).toBe(shiftDay(today, 9));
    expect(row.holdReason).toBe("ON_A_DATE");
    expect(await prisma.orderHold.count({ where: { orderId: order.id } })).toBe(1);
    expect((await prisma.orderHold.findFirstOrThrow({ where: { orderId: order.id } })).deliverOn?.toISOString().slice(0, 10)).toBe(shiftDay(today, 9));
    expect(row.followUpAt?.getTime()).toBe(row.holdUntil?.getTime());
  });

  it("keeps the store's own words for the reason, through a new date, and drops them when the hold ends", async () => {
    await prisma.reasonList.deleteMany({ where: { list: "hold" } });
    const { items } = (await getReasonLists()).hold;
    await updateReasonList("hold", { items: [...items, { id: "own_exam01", label: "After the exam", meaning: "OTHER", hidden: false }], version: null }, { adminId: owner });
    try {
      const order = await newOrder();
      const held = await placeOrderHold(order.id, { reason: "OTHER", reasonId: "own_exam01", deliverOn: shiftDay(today, 5) }, owner);
      expect(held).toMatchObject({ holdReason: "OTHER", holdReasonLabel: "After the exam" });
      const note = (await prisma.orderStatusHistory.findFirstOrThrow({ where: { orderId: order.id }, orderBy: { createdAt: "desc" } })).note;
      expect(note).toContain("After the exam");
      expect((await listScheduledOrders()).orders.find((o) => o.id === order.id)).toMatchObject({ reason: "OTHER", reasonLabel: "After the exam" });
      expect(await rescheduleOrderHold(order.id, { deliverOn: shiftDay(today, 7) }, owner)).toMatchObject({ holdReasonLabel: "After the exam" });
      expect(await rescheduleOrderHold(order.id, { deliverOn: shiftDay(today, 8), reason: "AWAY" }, owner)).toMatchObject({ holdReason: "AWAY", holdReasonLabel: null });
      expect(await endOrderHold(order.id, owner)).toMatchObject({ holdReason: null, holdReasonLabel: null });
      // An own reason the list doesn't have can't be used to skip the note "Other" asks for.
      const second = await newOrder();
      await expect(placeOrderHold(second.id, { reason: "OTHER", reasonId: "own_unknown", deliverOn: shiftDay(today, 5) }, owner)).rejects.toMatchObject({ statusCode: 400 });
    } finally {
      await prisma.reasonList.deleteMany({ where: { list: "hold" } });
      await prisma.configRevision.deleteMany({ where: { scope: "reason-lists" } });
    }
  });

  it("refuses a day in the past, and an order no longer scheduled", async () => {
    const order = await newOrder();
    await placeOrderHold(order.id, { reason: "ON_A_DATE", deliverOn: shiftDay(today, 4) }, owner);
    await expect(rescheduleOrderHold(order.id, { deliverOn: shiftDay(today, -1) }, owner)).rejects.toMatchObject({ statusCode: 400 });
    await endOrderHold(order.id, owner);
    await expect(rescheduleOrderHold(order.id, { deliverOn: shiftDay(today, 4) }, owner)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("the Scheduled tab", () => {
  it("lists every scheduled order by send day with its bucket, leaves the Pending count, and counts today's for the morning", async () => {
    const later = await newOrder();
    const soon = await newOrder("Bogura");
    await placeOrderHold(later.id, { reason: "AFTER_PAYDAY", deliverOn: shiftDay(today, 10) }, owner);
    await placeOrderHold(soon.id, { reason: "ON_A_DATE", deliverOn: shiftDay(today, 1) }, owner);

    const { orders, today: day } = await listScheduledOrders();
    expect(day).toBe(today);
    const mine = orders.filter((o) => o.id === later.id || o.id === soon.id);
    expect(mine.map((o) => o.id)).toEqual([soon.id, later.id]); // send day order
    expect(mine[0]).toMatchObject({ bucket: "today", deliverOn: shiftDay(today, 1), district: "Bogura", reason: "ON_A_DATE" });
    expect(mine[1]).toMatchObject({ bucket: "later", deliverOn: shiftDay(today, 10) });
    expect(mine[0]!.items[0]).toMatch(/Vitest/);
    expect(await scheduledDueToday(new Date(Date.now() + 10 * 60_000))).toBeGreaterThanOrEqual(1);

    const pendingIds = await prisma.order.count({ where: { status: "PENDING", deletedAt: null, holdUntil: null } });
    const stats = await getOrderStats();
    expect(stats.statusCounts.PENDING).toBe(pendingIds);
    expect(stats.queueCounts.onHold).toBeGreaterThanOrEqual(2);
  });

  it("confirming a scheduled order ends the schedule", async () => {
    const order = await newOrder();
    await placeOrderHold(order.id, { reason: "ON_A_DATE", deliverOn: shiftDay(today, 3) }, owner);
    await updateOrderStatus(order.id, { status: "CONFIRMED" } as never, owner);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ status: "CONFIRMED", holdUntil: null, holdDeliverOn: null });
  });

  it("GET /api/orders/scheduled needs a signed-in admin", async () => {
    expect((await request(app).get("/api/orders/scheduled")).status).toBe(401);
    const cookie = [`access_token=${signAccessToken({ adminId: owner, role: "OWNER" })}`];
    const res = await request(app).get("/api/orders/scheduled").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.orders)).toBe(true);
  });
});
