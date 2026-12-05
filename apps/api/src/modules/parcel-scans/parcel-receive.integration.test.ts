import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { permissionsForRole, type ParcelView, type ReceiveParcelInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asOwner, assertInventoryInvariants, cleanupFixtures, createStockedProduct, ownerId, placeOrder, stockOf } from "../../test-fixtures";
import { changeOrderStatus } from "../orders/order.service";
import { parcelQueueWhere } from "../orders/parcel-queues";
import { getOrderPaymentSummary, settleCourierCollected } from "../../domain/payments/payment-ledger.service";
import { confirmBatch, createBatch, recordScan } from "./parcel-scan.service";
import { findShopVariants, linkParcelCode, resolveParcelCode } from "./parcel-resolve.service";
import { correctParcelReceipt, getParcelView, receiveParcel } from "./parcel-receive.service";

// The unified scanner (docs/ORDER_OPERATIONS.md "Receive and inspect", owner decisions D1–D6): every code on a real parcel
// resolves; a parcel is received without a return request; only what is physically in hand becomes stock; the courier's
// money is never sales by default; duplicates, stale views and concurrent operators change nothing twice; corrections are
// compensating entries. After each scenario the stock ledger invariants (INV-1/2/3) are checked.

let owner: string;
let seq = 0;
const key = () => `rk-${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
let viewer: { adminId: string; permissions: ReturnType<typeof permissionsForRole> };

beforeAll(async () => {
  owner = await ownerId();
  viewer = { adminId: owner, permissions: permissionsForRole("OWNER") };
});
afterAll(async () => {
  await prisma.parcelCodeAlias.deleteMany({ where: { createdByAdminId: owner, code: { startsWith: "PRX" } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

/** A booked, shipped COD order (as booking leaves it): our label barcode, a consignment id and Steadfast's tracking link. */
async function shipped(quantity = 1, opts: { stock?: number; price?: number; lines?: number } = {}) {
  const { variants } = await createStockedProduct({ stocks: Array.from({ length: opts.lines ?? 1 }, () => opts.stock ?? 20), basePrice: opts.price ?? 500 });
  const order = await placeOrder(variants.map((v) => ({ variantId: v.id, quantity })));
  const tag = `${Date.now().toString(36)}${(seq++).toString(36)}`.toUpperCase();
  const consignment = `7${Date.now().toString().slice(-8)}${seq % 10}`;
  await changeOrderStatus(order.id, { status: "CONFIRMED", note: null }, owner);
  await prisma.order.update({
    where: { id: order.id },
    data: { trackingNumber: `SFR${tag}`, courierConsignmentId: consignment, courierBookedAt: new Date(), courierTrackingLink: `https://steadfast.com.bd/tl/Tk${tag}xYz` },
  });
  await changeOrderStatus(order.id, { status: "PACKED", note: null }, owner);
  await changeOrderStatus(order.id, { status: "SHIPPED", note: null }, owner);
  const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: { orderBy: { id: "asc" } } } });
  return { ...o, variantIds: variants.map((v) => v.id) };
}

const view = (orderId: string) => getParcelView(orderId, viewer);
async function receive(orderId: string, body: Omit<ReceiveParcelInput, "orderId" | "version"> & { version?: string }, k = key(), who = viewer) {
  const v = body.version ?? (await view(orderId)).version;
  return receiveParcel({ ...body, orderId, version: v } as ReceiveParcelInput, who, k);
}
const line = (orderItemId: string, f: Partial<Record<"kept" | "good" | "damaged" | "missing" | "wrong" | "other", number>> & { note?: string } = {}) => ({
  orderItemId,
  kept: 0,
  good: 0,
  damaged: 0,
  missing: 0,
  wrong: 0,
  other: 0,
  ...f,
});
const cancelledSms = (orderId: string) => prisma.outboxEvent.count({ where: { aggregateId: orderId, consumer: "customer-order-sms", payload: { path: ["touchpoint"], equals: "CANCELLED" } } });

describe("every code on a real parcel resolves", () => {
  it("Steadfast's return slip and label barcodes, its QR link, our label and our order number name the parcel; anything else is unknown", async () => {
    const o = await shipped();
    const slip = `003-0102-001-00${o.courierConsignmentId}`;
    expect(await resolveParcelCode(slip, "RETURN")).toMatchObject({ kind: "ORDER", orderId: o.id, matchedBy: "STEADFAST_SLIP" });
    expect(await resolveParcelCode(`002-0356-001-00${o.courierConsignmentId}`, "DISPATCH")).toMatchObject({ kind: "ORDER", orderId: o.id, matchedBy: "STEADFAST_SLIP" });
    expect(await resolveParcelCode(o.courierTrackingLink!, "RETURN")).toMatchObject({ kind: "ORDER", orderId: o.id, matchedBy: "STEADFAST_LINK" });
    expect(await resolveParcelCode(o.trackingNumber!, "RETURN")).toMatchObject({ orderId: o.id, matchedBy: "TRACKING" });
    expect(await resolveParcelCode(o.orderNumber.toLowerCase(), "RETURN")).toMatchObject({ orderId: o.id, matchedBy: "ORDER_NUMBER" });
    expect(await resolveParcelCode(o.courierConsignmentId!, "RETURN")).toMatchObject({ orderId: o.id, matchedBy: "CONSIGNMENT" });
    // Another store's parcel (its own database) or a stranger's sticker: unknown, nothing written.
    const before = await prisma.parcelScanEvent.count();
    expect(await resolveParcelCode("003-0102-001-00999999999", "RETURN")).toMatchObject({ kind: "UNKNOWN", orderId: null });
    expect(await prisma.parcelScanEvent.count()).toBe(before);
  });

  it("a batch return scan of the slip is accepted and says how it matched", async () => {
    const o = await shipped();
    await changeOrderStatus(o.id, { status: "CANCELLED", note: "Customer refused" }, owner);
    const batch = await createBatch(owner, "RETURN");
    const ev = await recordScan(batch.id, owner, { code: `003-0102-001-00${o.courierConsignmentId}`, clientScanId: key().replace(/[^A-Za-z0-9_-]/g, "") });
    expect(ev).toMatchObject({ result: "ACCEPTED", orderId: o.id, resolvedBy: "STEADFAST_SLIP" });
    await confirmBatch(batch.id, owner);
  });

  it("a product code in several parcels lists them all and never picks one — even when only one matches", async () => {
    const { variants } = await createStockedProduct({ stocks: [20], basePrice: 300 });
    const sku = (await prisma.productVariant.findUniqueOrThrow({ where: { id: variants[0]!.id } })).sku;
    const mk = async () => {
      const ord = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
      await changeOrderStatus(ord.id, { status: "CONFIRMED", note: null }, owner);
      await prisma.order.update({ where: { id: ord.id }, data: { courierConsignmentId: `6${Date.now()}${seq++}`, courierBookedAt: new Date() } });
      await changeOrderStatus(ord.id, { status: "SHIPPED", note: null }, owner);
      return ord;
    };
    const a = await mk();
    const one = await resolveParcelCode(sku, "RETURN");
    expect(one).toMatchObject({ kind: "CANDIDATES", matchedBy: "PRODUCT", orderId: null });
    expect(one.candidates.map((c) => c.orderId)).toEqual([a.id]);
    const b = await mk();
    const two = await resolveParcelCode(sku.toLowerCase(), "RETURN");
    expect(two.kind).toBe("CANDIDATES");
    expect(two.candidates.map((c) => c.orderId).sort()).toEqual([a.id, b.id].sort());
    // The phone on the order lists its parcels the same way.
    const phone = (await prisma.order.findUniqueOrThrow({ where: { id: a.id } })).customerPhone;
    expect((await resolveParcelCode(phone, "RETURN")).candidates.map((c) => c.orderId)).toContain(a.id);
  });

  it("a code linked by hand resolves next time; a code already naming another order can't be linked", async () => {
    const o = await shipped();
    const other = await shipped();
    const code = `PRX-STICKER-${Date.now()}`;
    expect((await resolveParcelCode(code, "RETURN")).kind).toBe("UNKNOWN");
    await linkParcelCode(code, o.id, owner);
    expect(await resolveParcelCode(code.toLowerCase(), "RETURN")).toMatchObject({ kind: "ORDER", orderId: o.id, matchedBy: "ALIAS" });
    await expect(linkParcelCode(code, other.id, owner)).rejects.toMatchObject({ statusCode: 409 });
    await expect(linkParcelCode(other.trackingNumber!, o.id, owner)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("receiving a parcel with no return request", () => {
  it("kept nothing: cancelled without the customer SMS, only what is in hand goes back, once", async () => {
    const o = await shipped(1);
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    const card = await view(o.id);
    expect(card).toMatchObject({ state: "READY_FOR_DISPATCH", receive: { mode: "DECIDE_OUTCOME", awaitingUnits: 1 } });

    const k = key();
    const r = await receive(o.id, { outcome: "FULL_RETURN", code: `003-0102-001-00${o.courierConsignmentId}`, lines: [line(o.items[0]!.id, { good: 1 })] }, k);
    expect(r.receipt).toMatchObject({ outcome: "FULL_RETURN", statusBefore: "SHIPPED", statusAfter: "CANCELLED" });
    expect(await stockOf(vid)).toBe(stock + 1);
    expect(await cancelledSms(o.id)).toBe(0);
    const after = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.receivedBackAt).not.toBeNull();
    expect(after.returnInspectedAt).not.toBeNull();
    expect(r.parcel.receive.mode).toBe("NOTHING");

    // The same confirm again (retry, double click): the first receipt, nothing more.
    const again = await receive(o.id, { outcome: "FULL_RETURN", version: card.version, lines: [line(o.items[0]!.id, { good: 1 })] }, k);
    expect(again).toMatchObject({ replayed: true, receipt: { id: r.receipt.id } });
    // A second operator working from the old card: refused, says who got there first.
    await expect(receive(o.id, { outcome: "FULL_RETURN", version: card.version, lines: [line(o.items[0]!.id, { good: 1 })] })).rejects.toMatchObject({ statusCode: 409, details: { code: "PARCEL_CHANGED" } });
    // A fresh card: nothing left to receive.
    await expect(receive(o.id, { lines: [line(o.items[0]!.id, { good: 1 })] })).rejects.toMatchObject({ statusCode: 409, details: { code: "NOTHING_TO_RECEIVE" } });
    expect(await stockOf(vid)).toBe(stock + 1);
    expect(await prisma.parcelReceipt.count({ where: { orderId: o.id } })).toBe(1);
    await assertInventoryInvariants(vid);
  });

  it("five caps: 2 good, 1 damaged, 2 missing — 2 sellable, 1 written off, 2 still waiting; the 2 arriving later close it", async () => {
    const o = await shipped(5);
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    await receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id, { good: 2, damaged: 1, missing: 2 })] });
    expect(await stockOf(vid)).toBe(stock + 2);
    const item = await prisma.orderItem.findUniqueOrThrow({ where: { id: o.items[0]!.id } });
    expect(item.restockedQuantity).toBe(3);
    expect(await prisma.stockMovement.count({ where: { variantId: vid, reason: "DAMAGED", sourceId: o.id } })).toBe(1);
    const mid = await view(o.id);
    expect(mid.receive).toMatchObject({ mode: "INSPECT", awaitingUnits: 2 });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).returnInspectedAt).toBeNull(); // still "To inspect"

    await receive(o.id, { lines: [line(o.items[0]!.id, { good: 2 })] });
    expect(await stockOf(vid)).toBe(stock + 4);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).returnInspectedAt).not.toBeNull();
    await assertInventoryInvariants(vid);
  });

  it("more than can come back, or nothing entered, is refused and changes nothing", async () => {
    const o = await shipped(2);
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    await expect(receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id, { good: 2, missing: 1 })] })).rejects.toMatchObject({ statusCode: 400, details: { code: "MORE_THAN_OUTSTANDING" } });
    await expect(receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id)] })).rejects.toMatchObject({ statusCode: 400, details: { code: "NOTHING_ENTERED" } });
    await expect(receive(o.id, { lines: [line(o.items[0]!.id, { good: 1 })] })).rejects.toMatchObject({ details: { code: "OUTCOME_REQUIRED" } });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("SHIPPED");
    expect(await stockOf(vid)).toBe(stock);
  });

  it("a wrong item back leaves the ordered unit waiting and says what came", async () => {
    const o = await shipped(1);
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    await receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id, { wrong: 1, note: "a white cap instead of black" })] });
    expect(await stockOf(vid)).toBe(stock);
    expect((await view(o.id)).receive).toMatchObject({ mode: "INSPECT", awaitingUnits: 1 });
    const notes = await prisma.orderStatusHistory.findMany({ where: { orderId: o.id }, select: { note: true } });
    expect(notes.some((n) => n.note?.includes("a white cap instead of black"))).toBe(true);
  });

  it("two operators confirming the same parcel at once: one receipt, stock back once", async () => {
    const o = await shipped(1);
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    const { version } = await view(o.id);
    const body = { version, outcome: "FULL_RETURN" as const, lines: [line(o.items[0]!.id, { good: 1 })] };
    const results = await Promise.allSettled([receive(o.id, body), receive(o.id, body)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { statusCode: 409 } });
    expect(await stockOf(vid)).toBe(stock + 1);
    await assertInventoryInvariants(vid);
  });
});

describe("partial delivery", () => {
  it("ordered 5, kept 2, 3 back: the 2 stay sold, the 3 come back, nothing is cancelled", async () => {
    const o = await shipped(5);
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    const r = await receive(o.id, { outcome: "PARTIAL", lines: [line(o.items[0]!.id, { kept: 2, good: 3 })] });
    expect(r.receipt).toMatchObject({ statusAfter: "PARTIALLY_DELIVERED", outcome: "PARTIAL" });
    const item = await prisma.orderItem.findUniqueOrThrow({ where: { id: o.items[0]!.id } });
    expect([item.returnedQuantity, item.restockedQuantity]).toEqual([3, 3]);
    expect(await stockOf(vid)).toBe(stock + 3);
    const lineView = r.parcel.lines[0]!;
    expect(lineView).toMatchObject({ ordered: 5, delivered: 2, returned: 3, received: 3, awaiting: 0 });
    expect(await prisma.returnRequest.count({ where: { orderId: o.id, status: "APPROVED" } })).toBe(1);
    await assertInventoryInvariants(vid);
  });

  it("the courier said partly delivered and the customer kept nothing: reconciled here, Returned, Steadfast's collection settles as the return charge", async () => {
    const o = await shipped(2);
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    await changeOrderStatus(o.id, { status: "PARTIALLY_DELIVERED", note: "Steadfast delivery status: partial_delivered" }, owner);
    await prisma.order.update({ where: { id: o.id }, data: { courierCollectedAmount: 100, courierCollectedAt: new Date() } });
    expect((await view(o.id)).receive.mode).toBe("RECONCILE");
    const r = await receive(o.id, { lines: [line(o.items[0]!.id, { good: 2 })] });
    expect(r.receipt.statusAfter).toBe("RETURNED");
    expect(await stockOf(vid)).toBe(stock + 2);
    const pay = await getOrderPaymentSummary(o.id);
    expect(pay.returnCharge).toBe(100);
    expect(pay.paid).toBe(0);
    await assertInventoryInvariants(vid);
  });
});

describe("the courier's money", () => {
  it("expected ৳total, got ৳100 on a refused parcel: a reason is required, then it is the return charge — not sales", async () => {
    const o = await shipped(2, { price: 999 });
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    const card = await view(o.id);
    expect(card.money?.expectedCod).toBe(Number(o.total));
    // No reason: refused, and the whole receipt is undone with it.
    await expect(receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id, { good: 2 })], money: { actualCollected: 100 } })).rejects.toMatchObject({ details: { code: "REASON_REQUIRED" } });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("SHIPPED");
    expect(await stockOf(vid)).toBe(stock);

    await receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id, { good: 2 })], money: { actualCollected: 100, courierCharge: 80, reason: "COURIER_CHARGE_ONLY" } });
    const pay = await getOrderPaymentSummary(o.id);
    expect([pay.paid, pay.returnCharge]).toEqual([0, 100]);
    const rc = await prisma.payment.findMany({ where: { orderId: o.id, status: "SUCCEEDED" } });
    expect(rc.map((p) => [p.purpose, Number(p.amount)])).toEqual([["RETURN_CHARGE", 100]]);
    const leg = await prisma.shipment.findFirst({ where: { orderId: o.id, trackedByCourier: true } });
    expect(leg && Number(leg.actualCharge)).toBe(80);
    // Steadfast's own figure arriving later is not counted again.
    await prisma.order.update({ where: { id: o.id }, data: { courierCollectedAmount: 100 } });
    expect(await settleCourierCollected(o.id)).toBe("SKIPPED");
    expect((await getOrderPaymentSummary(o.id)).returnCharge).toBe(100);
  });

  it("kept some: the money pays for what they kept first, the rest is the return charge; a second recording is refused", async () => {
    const o = await shipped(2, { price: 500 });
    await receive(o.id, { outcome: "PARTIAL", lines: [line(o.items[0]!.id, { kept: 1, good: 1 })] });
    const due = (await getOrderPaymentSummary(o.id)).amountDue;
    expect(due).toBeGreaterThan(0);
    // Kept 1 of 4; 1 back now, 2 missing. The money comes with the next parcel; a third can't record money again.
    const o2 = await shipped(4, { price: 400 });
    const r = await receive(o2.id, { outcome: "PARTIAL", lines: [line(o2.items[0]!.id, { kept: 1, good: 1, missing: 2 })], money: { actualCollected: 0, reason: "PARTIAL_DELIVERY" } });
    expect(r.receipt.statusAfter).toBe("PARTIALLY_DELIVERED");
    const due2 = (await getOrderPaymentSummary(o2.id)).amountDue;
    expect(due2).toBeGreaterThan(0);
    const done = await receive(o2.id, { lines: [line(o2.items[0]!.id, { good: 1 })], money: { actualCollected: due2 + 60, reason: "PARTIAL_DELIVERY" } });
    const pay = await getOrderPaymentSummary(o2.id);
    expect([pay.paid, pay.returnCharge, pay.amountDue]).toEqual([due2, 60, 0]);
    expect(done.receipt.actualCollected).toBe(due2 + 60);
    await expect(receive(o2.id, { lines: [line(o2.items[0]!.id, { good: 1 })], money: { actualCollected: 10, reason: "OTHER" } })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: "MONEY_ALREADY_RECORDED" },
    });
    expect((await view(o2.id)).receive.awaitingUnits).toBe(1);
  });

  it("without the Payments permission money can't be recorded — and the parcel isn't received either", async () => {
    const o = await shipped(1);
    const noMoney = { ...viewer, permissions: viewer.permissions.filter((p) => p !== "payments.record") };
    await expect(receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id, { good: 1 })], money: { actualCollected: 100, reason: "COURIER_CHARGE_ONLY" } }, key(), noMoney)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("SHIPPED");
    const card = await getParcelView(o.id, { ...noMoney, permissions: noMoney.permissions.filter((p) => p !== "payments.read") });
    expect(card.money).toBeNull();
  });
});

describe("other states", () => {
  it("cancelled after shipping: inspection only; cancelled before shipping or delivered: nothing to receive", async () => {
    const o = await shipped(1);
    await changeOrderStatus(o.id, { status: "CANCELLED", note: "Customer refused at the door" }, owner);
    expect((await view(o.id)).receive.mode).toBe("INSPECT");
    await receive(o.id, { lines: [line(o.items[0]!.id, { good: 1 })] });
    await assertInventoryInvariants(o.variantIds[0]!);

    const { variants } = await createStockedProduct({ stocks: [5] });
    const early = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
    await changeOrderStatus(early.id, { status: "CANCELLED", note: "Customer changed their mind" }, owner);
    expect((await view(early.id)).receive.mode).toBe("NOTHING");

    // Delivered on cash on delivery, yet in hand: it is offered as "not delivered", and never received without saying so.
    const d = await shipped(1);
    await changeOrderStatus(d.id, { status: "DELIVERED", note: null }, owner);
    const card = await view(d.id);
    expect(card).toMatchObject({ state: "DELIVERED", receive: { mode: "NOT_DELIVERED" } });
    await expect(receive(d.id, { lines: [line(d.items[0]!.id, { good: 1 })] })).rejects.toMatchObject({ statusCode: 400, details: { code: "NOT_DELIVERED_REQUIRED" } });
  });

  it("each line carries its unit price, so the screen can tell an item's price from a delivery charge", async () => {
    const o = await shipped(1, { price: 750 });
    expect((await view(o.id)).lines[0]).toMatchObject({ unitPrice: 750 });
  });

  it("a scanned-back refused parcel the courier later reports with a collection settles it as the return charge", async () => {
    const o = await shipped(1);
    await receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id, { good: 1 })] });
    await prisma.order.update({ where: { id: o.id }, data: { courierCollectedAmount: 120, courierCollectedAt: new Date() } });
    expect(await settleCourierCollected(o.id)).toBe("SETTLED");
    expect((await getOrderPaymentSummary(o.id)).returnCharge).toBe(120);
  });
});

describe("a different item came back (owner D2)", () => {
  it("the piece that came instead is identified and goes into stock; the ordered unit stays waiting with the customer", async () => {
    const o = await shipped();
    const { variants } = await createStockedProduct({ stocks: [5], basePrice: 900 });
    const instead = variants[0]!.id;
    const insteadSku = (await prisma.productVariant.findUniqueOrThrow({ where: { id: instead } })).sku;
    const ordered = o.variantIds[0]!;
    const [orderedBefore, insteadBefore] = [await stockOf(ordered), await stockOf(instead)];

    const r = await receive(o.id, { outcome: "FULL_RETURN", lines: [{ ...line(o.items[0]!.id, { wrong: 1 }), cameInstead: [{ variantId: instead, quantity: 1, damaged: false }] }] });
    expect(await stockOf(instead)).toBe(insteadBefore + 1);
    expect(await stockOf(ordered)).toBe(orderedBefore);
    expect(r.parcel.receive).toMatchObject({ mode: "INSPECT", awaitingUnits: 1 });
    const saved = await prisma.parcelReceipt.findUniqueOrThrow({ where: { id: r.receipt.id } });
    expect((saved.lines as Array<{ cameInstead: Array<{ variantId: string; label: string }> }>)[0]!.cameInstead).toEqual([expect.objectContaining({ variantId: instead, label: expect.stringContaining(insteadSku) })]);
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { variantId: instead, sourceType: "ParcelCameInstead" } });
    expect(movement).toMatchObject({ change: 1, reason: "ADJUSTMENT" });
    await assertInventoryInvariants(instead);
    await assertInventoryInvariants(ordered);
  });

  it("a damaged piece is only recorded, and naming more pieces than came back wrong is refused", async () => {
    const o = await shipped(2);
    const { variants } = await createStockedProduct({ stocks: [5], basePrice: 900 });
    const instead = variants[0]!.id;
    const before = await stockOf(instead);
    await expect(
      receive(o.id, { outcome: "FULL_RETURN", lines: [{ ...line(o.items[0]!.id, { wrong: 1, good: 1 }), cameInstead: [{ variantId: instead, quantity: 2, damaged: false }] }] }),
    ).rejects.toMatchObject({ statusCode: 400, details: { code: "MORE_THAN_WRONG" } });
    await receive(o.id, { outcome: "FULL_RETURN", lines: [{ ...line(o.items[0]!.id, { wrong: 1, good: 1 }), cameInstead: [{ variantId: instead, quantity: 1, damaged: true }] }] });
    expect(await stockOf(instead)).toBe(before);
  });

  it("finds the item by its sticker code, a link ending in the SKU, or a search", async () => {
    const { variants } = await createStockedProduct({ stocks: [1], basePrice: 400 });
    const v = await prisma.productVariant.findUniqueOrThrow({ where: { id: variants[0]!.id }, include: { product: true } });
    expect(await findShopVariants(v.sku.toLowerCase())).toEqual([expect.objectContaining({ variantId: v.id, sku: v.sku })]);
    expect(await findShopVariants(`https://shop.example/p/${v.sku}`)).toEqual([expect.objectContaining({ variantId: v.id })]);
    expect((await findShopVariants(v.product.name)).map((m) => m.variantId)).toContain(v.id);
    expect(await findShopVariants("x")).toEqual([]);
  });
});

describe("marked delivered, but the parcel came back", () => {
  /** Delivered the way Steadfast's update delivers it — no person, so the COD is the system's own booking. */
  async function deliveredByCourier(opts: { codNow?: number } = {}) {
    const o = await shipped(1, { price: 1000 });
    await changeOrderStatus(o.id, { status: "DELIVERED", note: null });
    if (opts.codNow !== undefined) await prisma.order.update({ where: { id: o.id }, data: { courierCodNow: opts.codNow } });
    return o;
  }

  it("the rider cut the COD to 0 and marked it delivered: the owner marks it not delivered — sale reversed, goods back in stock", async () => {
    const o = await deliveredByCourier({ codNow: 0 });
    expect((await getOrderPaymentSummary(o.id)).paid).toBeGreaterThan(0);
    const stockBefore = await stockOf(o.variantIds[0]!);
    expect((await view(o.id)).receive).toMatchObject({ mode: "NOT_DELIVERED", notDelivered: { collected: 0, canConfirm: true } });

    const res = await receive(o.id, { notDelivered: { collected: 0, note: "Rider marked delivered, COD 0" }, lines: [line(o.items[0]!.id, { good: 1 })] });

    const after = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after).toMatchObject({ status: "RETURNED", doorDecision: "REFUSED" });
    const money = await getOrderPaymentSummary(o.id);
    expect(money).toMatchObject({ paid: 0, returnCharge: 0, refundDue: 0 });
    expect(await stockOf(o.variantIds[0]!)).toBe(stockBefore + 1);
    expect(res.receipt).toMatchObject({ outcome: "NOT_DELIVERED", statusBefore: "DELIVERED", statusAfter: "RETURNED", actualCollected: 0 });
    expect((await view(o.id)).receive.mode).toBe("NOTHING");
    await assertInventoryInvariants(o.variantIds[0]!);
  });

  it("a parcel marked delivered with the COD cut to 0 is on the Delivered, COD 0 list until it is received as not delivered", async () => {
    const o = await deliveredByCourier({ codNow: 0 });
    const listed = () => prisma.order.count({ where: { id: o.id, ...parcelQueueWhere("deliveredUnpaid", new Date()) } });
    expect(await listed()).toBe(1);
    // A delivered parcel Steadfast still shows the full COD for is not on it.
    const paid = await deliveredByCourier({ codNow: 1000 });
    expect(await prisma.order.count({ where: { id: paid.id, ...parcelQueueWhere("deliveredUnpaid", new Date()) } })).toBe(0);

    await receive(o.id, { notDelivered: { collected: 0, note: "Rider marked delivered, COD 0" }, lines: [line(o.items[0]!.id, { good: 1 })] });
    expect(await listed()).toBe(0);
  });

  it("what the rider did collect (the delivery charge) is kept as the return charge; a damaged piece is written off", async () => {
    const o = await deliveredByCourier({ codNow: 120 });
    expect((await view(o.id)).receive.notDelivered).toMatchObject({ collected: 120 });
    const stockBefore = await stockOf(o.variantIds[0]!);
    await receive(o.id, { notDelivered: { collected: 120, note: "Refused, paid the delivery charge" }, lines: [line(o.items[0]!.id, { damaged: 1 })] });
    expect(await getOrderPaymentSummary(o.id)).toMatchObject({ paid: 0, returnCharge: 120, refundDue: 0 });
    expect(await stockOf(o.variantIds[0]!)).toBe(stockBefore);
    await assertInventoryInvariants(o.variantIds[0]!);
  });

  it("only the owner or a manager may reverse the sale; staff can't, and nothing changes", async () => {
    const o = await deliveredByCourier({ codNow: 0 });
    const staff = { adminId: owner, permissions: permissionsForRole("STAFF") };
    expect(permissionsForRole("MANAGER")).toContain("returns.reverse_sale");
    expect((await getParcelView(o.id, staff)).receive.notDelivered).toMatchObject({ canConfirm: false });
    await expect(receive(o.id, { notDelivered: { collected: 0, note: "staff try" }, lines: [line(o.items[0]!.id, { good: 1 })] }, key(), staff)).rejects.toMatchObject({
      statusCode: 403,
      details: { code: "MONEY_PERMISSION" },
    });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("DELIVERED");
  });

  it("courier cash a person recorded is never replaced here: refused with the way out, nothing half-done", async () => {
    const o = await shipped(1, { price: 1000 });
    await changeOrderStatus(o.id, { status: "DELIVERED", note: null }, owner); // a person marked it delivered
    const stockBefore = await stockOf(o.variantIds[0]!);
    await expect(receive(o.id, { notDelivered: { collected: 0, note: "came back" }, lines: [line(o.items[0]!.id, { good: 1 })] })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: "MONEY_RECORDED_BY_PERSON" },
    });
    const after = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.status).toBe("DELIVERED");
    expect(after.doorDecision).toBeNull();
    expect(await stockOf(o.variantIds[0]!)).toBe(stockBefore);
  });

  it("'not delivered' is refused on a parcel that isn't marked delivered", async () => {
    const o = await shipped(1);
    await expect(receive(o.id, { outcome: "FULL_RETURN", notDelivered: { collected: 0, note: "wrong mode" }, lines: [line(o.items[0]!.id, { good: 1 })] })).rejects.toMatchObject({
      statusCode: 400,
      details: { code: "NOT_MARKED_DELIVERED" },
    });
  });
});

describe("corrections", () => {
  it("good ↔ damaged and good → never there, by compensating entries; the ledger stays whole", async () => {
    const o = await shipped(4);
    const vid = o.variantIds[0]!;
    const stock = await stockOf(vid);
    const r = await receive(o.id, { outcome: "FULL_RETURN", lines: [line(o.items[0]!.id, { good: 3, damaged: 1 })] });
    expect(await stockOf(vid)).toBe(stock + 3);

    const k = key();
    await correctParcelReceipt(r.receipt.id, { reason: "one good cap was torn", lines: [{ orderItemId: o.items[0]!.id, from: "GOOD", to: "DAMAGED", quantity: 1 }] }, viewer, k);
    expect(await stockOf(vid)).toBe(stock + 2);
    // Replayed: nothing more.
    await correctParcelReceipt(r.receipt.id, { reason: "one good cap was torn", lines: [{ orderItemId: o.items[0]!.id, from: "GOOD", to: "DAMAGED", quantity: 1 }] }, viewer, k);
    expect(await stockOf(vid)).toBe(stock + 2);

    await correctParcelReceipt(r.receipt.id, { reason: "the damaged one was only dusty", lines: [{ orderItemId: o.items[0]!.id, from: "DAMAGED", to: "GOOD", quantity: 1 }] }, viewer);
    expect(await stockOf(vid)).toBe(stock + 3);

    const fixed = await correctParcelReceipt(r.receipt.id, { reason: "counted one too many", lines: [{ orderItemId: o.items[0]!.id, from: "GOOD", to: "UNRESOLVED", quantity: 1 }] }, viewer);
    expect(await stockOf(vid)).toBe(stock + 2);
    expect(fixed.parcel.receive).toMatchObject({ mode: "INSPECT", awaitingUnits: 1 });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).returnInspectedAt).toBeNull();

    await expect(
      correctParcelReceipt(r.receipt.id, { reason: "too many", lines: [{ orderItemId: o.items[0]!.id, from: "GOOD", to: "DAMAGED", quantity: 5 }] }, viewer),
    ).rejects.toMatchObject({ details: { code: "MORE_THAN_RECEIVED" } });
    expect(await prisma.parcelReceipt.count({ where: { correctsReceiptId: r.receipt.id } })).toBe(3);
    await assertInventoryInvariants(vid);
  });
});

describe("HTTP", () => {
  it("resolve, the parcel card and receive — the receive needs an Idempotency-Key", async () => {
    const agent = await asOwner();
    const o = await shipped(1);
    const res = await agent.post("/api/parcel-scans/resolve", { code: `003-0102-001-00${o.courierConsignmentId}`, mode: "RETURN" });
    expect(res.body).toMatchObject({ kind: "ORDER", orderId: o.id });
    const card = (await agent.get(`/api/parcel-scans/parcels/${o.id}`)).body as ParcelView;
    expect(card.receive.mode).toBe("DECIDE_OUTCOME");
    const body = { orderId: o.id, version: card.version, outcome: "FULL_RETURN", lines: [{ orderItemId: o.items[0]!.id, good: 1 }] };
    expect((await agent.post("/api/parcel-scans/receive", body)).status).toBe(400);
    const k = key();
    const first = await agent.post("/api/parcel-scans/receive", body).set("Idempotency-Key", k);
    expect(first.status).toBe(201);
    const again = await agent.post("/api/parcel-scans/receive", body).set("Idempotency-Key", k);
    expect([again.status, again.body.receipt.id]).toEqual([200, first.body.receipt.id]);
  });
});
