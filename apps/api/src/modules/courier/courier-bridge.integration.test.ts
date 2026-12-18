import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

// Steadfast's API is replaced: the status API answers what each test says; nothing reaches Steadfast.
const courier = vi.hoisted(() => ({ status: "pending" }));
vi.mock("../../providers/courier/steadfast", async (original) => ({
  ...(await original<typeof import("../../providers/courier/steadfast")>()),
  getSteadfastBalance: vi.fn(async () => 4820),
  getSteadfastPayments: vi.fn(async () => ({ payments: [{ payment_id: "SFC-1", amount: 1000, total: 950, status_label: "ready", created_at: "2026-12-18" }] })),
  getSteadfastFraudCheck: vi.fn(async () => {
    throw new Error("no courier in tests");
  }),
  getSteadfastStatusByConsignmentId: vi.fn(async () => courier.status),
  getSteadfastStatusByInvoice: vi.fn(async () => null),
  getSteadfastTrackings: vi.fn(async () => ({
    status: 200,
    tracking: [
      { text: "Consignment has been marked as Pending.", user_type: "admin", created_at: "2026-12-18 10:00:00" },
      { text: "Consignment created by Sender(API).", user_type: "merchant", created_at: "2026-12-17 09:00:00" },
    ],
  })),
}));
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { updateOrderDetails, updateOrderStatus } from "../orders/order.service";
import { handleSteadfastWebhook } from "./courier.service";
import { backfillBridgeSignals } from "./courier-bridge.service";
import { courierDesk, parcelHistory, requestCodChange, resolveHandoverParcel } from "./courier-desk.service";

let admin: string;
let seq = Math.floor(Date.now() / 1000) * 1000 + 300;
const orders: string[] = [];
const handoverKeys: string[] = [];
beforeAll(async () => {
  admin = await ownerId();
});
beforeEach(() => {
  courier.status = "pending";
});
afterAll(async () => {
  await prisma.courierReturnHandover.deleteMany({ where: { eventKey: { in: handoverKeys } } });
  await prisma.courierWebhookEvent.deleteMany({ where: { orderId: { in: orders } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

/** A shipped COD order of 1510, booked with Steadfast for 1510. */
async function shipped() {
  const { variants } = await createStockedProduct({ stocks: [10], basePrice: 1510 });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
  orders.push(order.id);
  const consignmentId = String(++seq);
  await prisma.order.update({ where: { id: order.id }, data: { shippingFee: 0, total: 1510, courierConsignmentId: consignmentId, courierCodBooked: 1510 } });
  for (const s of ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"] as const) await updateOrderStatus(order.id, { status: s }, admin);
  return { order, consignmentId };
}

const lines = (id: string, text: string) => prisma.orderStatusHistory.count({ where: { orderId: id, note: { contains: text } } });
const flag = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, select: { courierUpdateNeeded: true, courierUpdateExpect: true, courierCodNow: true } });
const edit = (cid: string, changed: string[], values: Record<string, unknown>, at = "2099-01-01 10:00:00") => ({
  notification_type: "consignment_update", consignment_id: Number(cid), invoice: "x", changed, values, updated_at: at,
});

describe("return lists Steadfast accepted", () => {
  it("keeps each list once, matches its parcels to orders, and shows the ones nobody scanned until they are scanned or explained", async () => {
    const a = await shipped();
    const b = await shipped();
    const key = `test-list-${seq}`;
    handoverKeys.push(key);
    const body = {
      notification_type: "return_list_accepted", event_id: key, item_count: 2, status: 3, updated_at: "2026-12-18 17:22:32",
      consignments: [{ consignment_id: Number(a.consignmentId), invoice: a.order.orderNumber }, { consignment_id: Number(b.consignmentId), invoice: b.order.orderNumber }],
    };
    expect(await handleSteadfastWebhook(body)).toBe("APPLIED");
    await handleSteadfastWebhook(body);
    const lists = await prisma.courierReturnHandover.findMany({ where: { eventKey: key }, include: { parcels: true } });
    expect(lists).toHaveLength(1);
    expect(lists[0]!.acceptedAt.toISOString()).toBe("2026-12-18T11:22:32.000Z");
    expect(lists[0]!.parcels.map((p) => p.orderId).sort()).toEqual([a.order.id, b.order.id].sort());

    const list = () => courierDesk({ money: false }).then((d) => d.returns.handovers.find((h) => h.id === lists[0]!.id)!);
    expect((await list()).missing.map((m) => m.orderId).sort()).toEqual([a.order.id, b.order.id].sort());

    await prisma.order.update({ where: { id: a.order.id }, data: { receivedBackAt: new Date() } });
    const parcelB = lists[0]!.parcels.find((p) => p.orderId === b.order.id)!;
    await resolveHandoverParcel(parcelB.id, "Rider still has it — he will bring it tomorrow", admin);
    expect(await list()).toMatchObject({ scanned: 1, resolved: 1, missing: [] });
  });
});

describe("return progress and cancel requests", () => {
  it("keeps the return status and only lets a newer word replace it", async () => {
    const { order, consignmentId } = await shipped();
    const push = (s: string, at: string) => handleSteadfastWebhook({ notification_type: "return_status", consignment_id: Number(consignmentId), return_status: s, updated_at: at });
    await push("assigned", "2026-12-18 12:00:00");
    await push("processing", "2026-12-17 12:00:00");
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { courierReturnStatus: true } })).toEqual({ courierReturnStatus: "assigned" });
  });

  it("keeps the rider's words with one timeline line; the desk lists it until Steadfast approves it", async () => {
    const { order, consignmentId } = await shipped();
    const push = (verify: number) =>
      handleSteadfastWebhook({
        notification_type: "cancel_request", consignment_id: Number(consignmentId), cancel_request_id: 9001, reason_id: 20, verify_status: verify,
        note: '"কাস্টমার পার্সেল নিবেনা', updated_at: "2099-01-01 10:00:00",
      });
    await push(1);
    const desk = await courierDesk({ money: false });
    expect(desk.panel.cancelRequests.find((o) => o.id === order.id)).toMatchObject({ cancelNote: "কাস্টমার পার্সেল নিবেনা", cancelApproved: false });
    await push(3);
    expect(await lines(order.id, "asked to cancel")).toBe(1);
    expect((await courierDesk({ money: false })).panel.cancelRequests.some((o) => o.id === order.id)).toBe(false);
  });
});

describe("tell the courier clears itself when the panel shows the change", () => {
  it("a new phone on a shipped parcel: cleared by the panel's phone edit, with a line saying so", async () => {
    const { order, consignmentId } = await shipped();
    await updateOrderDetails(order.id, { customerPhone: "01811111111" }, admin);
    expect(await flag(order.id)).toMatchObject({ courierUpdateNeeded: true, courierUpdateExpect: { phone: "01811111111" } });
    await handleSteadfastWebhook(edit(consignmentId, ["cus_phone"], { cus_phone: "+880 1811-111111" }));
    expect((await flag(order.id)).courierUpdateNeeded).toBe(false);
    expect(await lines(order.id, "Courier told — Steadfast now shows the new phone")).toBe(1);
  });

  it("a COD asked from the site: a different amount leaves it open, the asked amount clears it", async () => {
    const { order, consignmentId } = await shipped();
    await requestCodChange(order.id, { amount: 1200, reason: "PRICE_AGREED" }, admin);
    expect(await flag(order.id)).toMatchObject({ courierUpdateNeeded: true, courierUpdateExpect: { cod: 1200 } });
    await handleSteadfastWebhook(edit(consignmentId, ["cod_amount"], { cod_amount: 1300 }, "2099-01-01 10:00:00"));
    expect((await flag(order.id)).courierUpdateNeeded).toBe(true);
    await handleSteadfastWebhook(edit(consignmentId, ["cod_amount"], { cod_amount: 1200 }, "2099-01-01 10:05:00"));
    expect(await flag(order.id)).toMatchObject({ courierUpdateNeeded: false, courierUpdateExpect: null });
    expect((await flag(order.id)).courierCodNow?.toNumber()).toBe(1200);
    // The total is not touched: what is collected is booked on delivery.
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { total: true } })).total.toNumber()).toBe(1510);
  });

  it("a change a push can't show (alternative phone) stays for a person even when the rest is met", async () => {
    const { order, consignmentId } = await shipped();
    await updateOrderDetails(order.id, { customerPhone: "01822222222", altPhone: "01933333333" }, admin);
    await handleSteadfastWebhook(edit(consignmentId, ["cus_phone"], { cus_phone: "01822222222" }));
    expect(await flag(order.id)).toMatchObject({ courierUpdateNeeded: true, courierUpdateExpect: { manual: true } });
  });

  it("refuses a COD change on a parcel that is not booked, or already delivered", async () => {
    const { order } = await shipped();
    await prisma.order.update({ where: { id: order.id }, data: { courierConsignmentId: null } });
    await expect(requestCodChange(order.id, { amount: 1000, reason: "PRICE_AGREED" }, admin)).rejects.toThrow(/isn't booked/);
    const d = await shipped();
    courier.status = "delivered";
    await updateOrderStatus(d.order.id, { status: "DELIVERED" }, admin);
    await expect(requestCodChange(d.order.id, { amount: 1000, reason: "PRICE_AGREED" }, admin)).rejects.toThrow(/already delivered/);
  });
});

describe("the desk and the parcel history", () => {
  it("shows a COD the hub cut on the way, and balance + ready payouts for those who manage the courier", async () => {
    const { order, consignmentId } = await shipped();
    await handleSteadfastWebhook({
      notification_type: "tracking_update", consignment_id: Number(consignmentId), invoice: "x",
      tracking_message: 'Amount has been changed  from "1510" to "120"', updated_at: "2099-01-01 11:00:00",
    });
    // courierCodAt is Steadfast's own time (2099 here): the desk's 7-day window counts from it.
    const desk = await courierDesk();
    expect(desk.panel.codCutOnTheWay.find((o) => o.id === order.id)).toMatchObject({ codNow: 120, codBooked: 1510 });
    expect(desk.money).toMatchObject({ balance: 4820, payouts: [{ id: "SFC-1", net: 950, status: "ready" }] });
    expect((await courierDesk({ money: false })).money.balance).toBeNull();
  });

  it("returns the parcel's history oldest first", async () => {
    const { order } = await shipped();
    const h = await parcelHistory(order.id, { fresh: true });
    expect(h.steps.map((s) => s.text)).toEqual(["Consignment created by Sender(API).", "Consignment has been marked as Pending."]);
    expect(h.steps[0]).toMatchObject({ by: "merchant", at: "2026-12-17T03:00:00.000Z" });
  });
});

describe("backfill from the webhook log", () => {
  it("replays logged return statuses and cancel requests once", async () => {
    const { order, consignmentId } = await shipped();
    await prisma.courierWebhookEvent.createMany({
      data: [
        { notificationType: "return_status", consignmentId, orderId: order.id, outcome: "APPLIED", payload: { notification_type: "return_status", consignment_id: Number(consignmentId), return_status: "processing", updated_at: "2026-12-18 12:00:00" } },
        { notificationType: "cancel_request", consignmentId, orderId: order.id, outcome: "APPLIED", payload: { notification_type: "cancel_request", consignment_id: Number(consignmentId), cancel_request_id: 77, verify_status: 3, note: "x", updated_at: "2026-12-18 11:00:00" } },
      ],
    });
    await backfillBridgeSignals({ days: 3650 });
    await backfillBridgeSignals({ days: 3650 });
    const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { courierReturnStatus: true, courierCancelVerify: true } });
    expect(o).toEqual({ courierReturnStatus: "processing", courierCancelVerify: 3 });
    expect(await lines(order.id, "asked to cancel")).toBe(1);
  });
});
