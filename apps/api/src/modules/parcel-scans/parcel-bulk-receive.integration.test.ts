import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { permissionsForRole } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { assertInventoryInvariants, cleanupFixtures, createStockedProduct, ownerId, placeOrder, stockOf } from "../../test-fixtures";
import { changeOrderStatus, receiveReturnedParcel } from "../orders/order.service";
import { recordStockCount } from "../../domain/finance/stock-check.service";
import { bulkReceiveParcels } from "./parcel-bulk-receive.service";
import { correctParcelReceipt, getParcelView, receiveParcel } from "./parcel-receive.service";

// Many returned parcels at once: each goes through the scanner's own receive; a parcel the customer may have kept
// something from, or with nothing to receive, is left for a person; the preview changes nothing; a retry receives
// nothing twice.

let owner: string;
let viewer: { adminId: string; permissions: ReturnType<typeof permissionsForRole> };
let seq = 0;

beforeAll(async () => {
  owner = await ownerId();
  viewer = { adminId: owner, permissions: permissionsForRole("OWNER") };
});
afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

async function shipped(collected: number | null = null) {
  const { variants } = await createStockedProduct({ stocks: [10], basePrice: 500 });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
  await changeOrderStatus(order.id, { status: "CONFIRMED", note: null }, owner);
  await prisma.order.update({ where: { id: order.id }, data: { courierConsignmentId: `8${Date.now().toString().slice(-8)}${seq++}`, courierBookedAt: new Date() } });
  await changeOrderStatus(order.id, { status: "PACKED", note: null }, owner);
  await changeOrderStatus(order.id, { status: "SHIPPED", note: null }, owner);
  if (collected !== null) await prisma.order.update({ where: { id: order.id }, data: { courierCollectedAmount: collected, courierCollectedAt: new Date() } });
  return { id: order.id, variantId: variants[0]!.id };
}

describe("bulk receive", () => {
  it("previews, receives the refused parcels in one go, leaves the rest for a person, and never receives twice", async () => {
    const refused = await shipped();
    const chargeOnly = await shipped(120); // the rider collected the delivery charge only
    const mayHaveKept = await shipped(500); // as much as the item: the customer may have kept it
    const delivered = await shipped();
    await changeOrderStatus(delivered.id, { status: "DELIVERED", note: null }, owner);
    // Less than the item's price, far more than a delivery charge: kept at a price agreed at the door (live 2026-12-22:
    // 1,400 collected on two 1,590 jackets was received as "kept nothing").
    const bargained = await shipped(400);
    const ids = [refused.id, chargeOnly.id, mayHaveKept.id, delivered.id, bargained.id];
    const before = await Promise.all([refused, chargeOnly].map((o) => stockOf(o.variantId)));

    const preview = await bulkReceiveParcels({ orderIds: ids, condition: "GOOD", dryRun: true }, viewer, "bulk:preview");
    expect(preview.rows.map((r) => r.action)).toEqual(["RECEIVE", "RECEIVE", "SKIP", "SKIP", "SKIP"]);
    // Every row names what is in the parcel, so it can be matched by eye.
    expect(preview.rows.every((r) => r.customerName && r.items.length > 0 && r.items.every((i) => i.name && i.units > 0))).toBe(true);
    expect(preview.rows[2]!.reason).toMatch(/may have kept/);
    expect(preview.rows[4]!.reason).toMatch(/may have kept/);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: refused.id } })).status).toBe("SHIPPED");

    const key = `bulk:t-${Date.now()}`;
    const done = await bulkReceiveParcels({ orderIds: ids, condition: "GOOD", dryRun: false }, viewer, key);
    expect(done.rows.map((r) => r.action)).toEqual(["RECEIVED", "RECEIVED", "SKIP", "SKIP", "SKIP"]);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: bargained.id } })).status).toBe("SHIPPED");
    const after = await Promise.all([refused, chargeOnly].map((o) => stockOf(o.variantId)));
    expect(after).toEqual(before.map((n) => n + 1));
    for (const o of [refused, chargeOnly]) await assertInventoryInvariants(o.variantId);

    // A retried confirm: each parcel is already back, nothing moves again.
    const again = await bulkReceiveParcels({ orderIds: ids, condition: "GOOD", dryRun: false }, viewer, key);
    expect(again.rows.slice(0, 2).map((r) => r.action)).toEqual(["SKIP", "SKIP"]);
    expect(await Promise.all([refused, chargeOnly].map((o) => stockOf(o.variantId)))).toEqual(after);
    expect(await prisma.parcelReceipt.count({ where: { orderId: { in: [refused.id, chargeOnly.id] } } })).toBe(2);
  });

  // Live 2026-12-25: 33 parcels scanned back, then the whole shelf counted — receiving them would have added every piece twice.
  it("asks about parcels counted since they were scanned back, and adds nothing for the ones already in the count", async () => {
    const counted = await shipped();
    const notInCount = await shipped();
    const plain = await shipped();
    const scannedBack = new Date(Date.now() - 60_000);
    for (const o of [counted, notInCount, plain]) await prisma.order.update({ where: { id: o.id }, data: { receivedBackAt: scannedBack } });
    const actor = { type: "ADMIN" as const, adminId: owner, label: "test", permissions: viewer.permissions };
    for (const o of [counted, notInCount]) await recordStockCount({ variantId: o.variantId, counted: await stockOf(o.variantId) }, actor);
    const ids = [counted.id, notInCount.id, plain.id];
    const before = await Promise.all([counted, notInCount, plain].map((o) => stockOf(o.variantId)));

    const preview = await bulkReceiveParcels({ orderIds: ids, condition: "GOOD", dryRun: true }, viewer, "bulk:preview");
    expect(preview.rows.map((r) => [r.action, r.countedOn !== null, r.countedUnits])).toEqual([["RECEIVE", true, 1], ["RECEIVE", true, 1], ["RECEIVE", false, 0]]);

    // Without an answer the counted ones wait; the other is received.
    const unanswered = await bulkReceiveParcels({ orderIds: ids, condition: "GOOD", dryRun: false }, viewer, `bulk:u-${Date.now()}`);
    expect(unanswered.rows.map((r) => r.action)).toEqual(["SKIP", "SKIP", "RECEIVED"]);

    const yes = await bulkReceiveParcels({ orderIds: [counted.id], condition: "GOOD", alreadyCounted: true, dryRun: false }, viewer, `bulk:y-${Date.now()}`);
    const no = await bulkReceiveParcels({ orderIds: [notInCount.id], condition: "GOOD", alreadyCounted: false, dryRun: false }, viewer, `bulk:n-${Date.now()}`);
    expect([yes, no].map((r) => r.rows[0]!.action)).toEqual(["RECEIVED", "RECEIVED"]);
    expect(await Promise.all([counted, notInCount, plain].map((o) => stockOf(o.variantId)))).toEqual([before[0]!, before[1]! + 1, before[2]! + 1]);
    const done = await prisma.order.findUniqueOrThrow({ where: { id: counted.id }, include: { items: true } });
    expect(done.returnInspectedAt).not.toBeNull();
    expect(done.items[0]!.restockedQuantity).toBe(1);
    for (const o of [counted, notInCount, plain]) await assertInventoryInvariants(o.variantId);
  });

  it("refuses a single receipt without the answer, and a correction leaves the shelf as counted", async () => {
    const o = await shipped();
    await prisma.order.update({ where: { id: o.id }, data: { receivedBackAt: new Date(Date.now() - 60_000) } });
    await recordStockCount({ variantId: o.variantId, counted: await stockOf(o.variantId) }, { type: "ADMIN", adminId: owner, label: "test", permissions: viewer.permissions });
    const before = await stockOf(o.variantId);
    const view = await getParcelView(o.id, viewer);
    expect(view.countedSince?.orderItemIds).toEqual([view.lines[0]!.orderItemId]);
    const input = {
      orderId: o.id,
      version: view.version,
      outcome: "FULL_RETURN" as const,
      lines: [{ orderItemId: view.lines[0]!.orderItemId, kept: 0, good: 1, damaged: 0, missing: 0, wrong: 0, other: 0 }],
    };
    await expect(receiveParcel(input, viewer, `t:${o.id}:1`)).rejects.toMatchObject({ statusCode: 409, details: { code: "COUNTED_SINCE" } });
    const { receipt } = await receiveParcel({ ...input, alreadyCounted: true }, viewer, `t:${o.id}:2`);
    expect(await stockOf(o.variantId)).toBe(before);
    await correctParcelReceipt(receipt.id, { reason: "never in the parcel", lines: [{ orderItemId: view.lines[0]!.orderItemId, from: "GOOD", to: "UNRESOLVED", quantity: 1 }] }, viewer, `c:${o.id}`);
    expect(await stockOf(o.variantId)).toBe(before);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).returnInspectedAt).toBeNull();
    await assertInventoryInvariants(o.variantId);
  });

  it("leaves an item sold past its shelf below zero, where the count and later sales put it", async () => {
    const o = await shipped();
    await prisma.order.update({ where: { id: o.id }, data: { receivedBackAt: new Date(Date.now() - 60_000) } });
    await recordStockCount({ variantId: o.variantId, counted: await stockOf(o.variantId) }, { type: "ADMIN", adminId: owner, label: "test", permissions: viewer.permissions });
    const shelf = await stockOf(o.variantId);
    await prisma.productVariant.update({ where: { id: o.variantId }, data: { stock: -3 } });
    try {
      const res = await bulkReceiveParcels({ orderIds: [o.id], condition: "GOOD", alreadyCounted: true, dryRun: false }, viewer, `bulk:neg-${Date.now()}`);
      expect(res.rows[0]).toMatchObject({ action: "RECEIVED" });
      expect(await stockOf(o.variantId)).toBe(-3);
    } finally {
      // Other suites add up every unit owed in this database (the stock cutover's deficit).
      await prisma.productVariant.update({ where: { id: o.variantId }, data: { stock: shelf } });
    }
  });

  it("asks the same on the order page's Receive", async () => {
    const o = await shipped();
    await changeOrderStatus(o.id, { status: "CANCELLED", note: "refused" }, owner);
    await prisma.order.update({ where: { id: o.id }, data: { receivedBackAt: new Date(Date.now() - 60_000) } });
    await recordStockCount({ variantId: o.variantId, counted: await stockOf(o.variantId) }, { type: "ADMIN", adminId: owner, label: "test", permissions: viewer.permissions });
    const before = await stockOf(o.variantId);
    await expect(receiveReturnedParcel(o.id, owner, {})).rejects.toMatchObject({ statusCode: 409, details: { code: "COUNTED_SINCE" } });
    expect(await stockOf(o.variantId)).toBe(before);
    await receiveReturnedParcel(o.id, owner, { alreadyCounted: true });
    expect(await stockOf(o.variantId)).toBe(before);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).returnInspectedAt).not.toBeNull();
    await assertInventoryInvariants(o.variantId);
  });
});
