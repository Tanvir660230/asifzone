import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { businessDate, permissionsForRole, type ReceiveParcelInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { getTimezone } from "../../domain/config/commerce-settings";
import { changeOrderStatus } from "../orders/order.service";
import { confirmBatch, createBatch, recordScan } from "./parcel-scan.service";
import { correctParcelReceipt, getParcelView, receiveParcel } from "./parcel-receive.service";
import { returnsHistory } from "./returns-history.service";

// Returns history (Orders › Returns history): what came back by store day, read from the scanner's receipts with their
// corrections applied, plus parcels only scanned back; money only for payments.read; repeat returners flagged.

let owner: string;
let today: string;
let seq = 0;
const key = () => `rh-${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const viewer = () => ({ adminId: owner, permissions: permissionsForRole("OWNER") });

beforeAll(async () => {
  owner = await ownerId();
  today = businessDate(new Date(), await getTimezone());
});
afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

/** A booked, shipped COD order with its own phone (so repeat-returner counts see only this test's parcels). */
async function shipped(quantity: number, opts: { price?: number; phone?: string } = {}) {
  const { variants } = await createStockedProduct({ stocks: [20], basePrice: opts.price ?? 500 });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity }]);
  await changeOrderStatus(order.id, { status: "CONFIRMED", note: null }, owner);
  await prisma.order.update({
    where: { id: order.id },
    data: { courierConsignmentId: `5${Date.now().toString().slice(-8)}${seq++ % 10}`, courierBookedAt: new Date(), customerPhone: opts.phone ?? `0179${Date.now().toString().slice(-7)}` },
  });
  await changeOrderStatus(order.id, { status: "SHIPPED", note: null }, owner);
  return prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: { orderBy: { id: "asc" } } } });
}

async function receiveAll(orderId: string, counts: { good?: number; damaged?: number; missing?: number; wrong?: number }) {
  const card = await getParcelView(orderId, viewer());
  const input: ReceiveParcelInput = {
    orderId,
    version: card.version,
    outcome: "FULL_RETURN",
    lines: card.lines.map((l) => ({ orderItemId: l.orderItemId, kept: 0, good: counts.good ?? 0, damaged: counts.damaged ?? 0, missing: counts.missing ?? 0, wrong: counts.wrong ?? 0, other: 0 })),
  } as ReceiveParcelInput;
  return receiveParcel(input, viewer(), key());
}

describe("returns history", () => {
  it("lists a received parcel on its store day, with a later correction already applied", async () => {
    const o = await shipped(3, { price: 800 });
    const r = await receiveAll(o.id, { good: 2, damaged: 1 });
    await correctParcelReceipt(r.receipt.id, { reason: "one good piece was stained", lines: [{ orderItemId: o.items[0]!.id, from: "GOOD", to: "DAMAGED", quantity: 1 }] }, viewer());

    const h = await returnsHistory({ from: today, to: today, q: o.orderNumber }, viewer());
    expect(h.searched).toBe(true);
    expect(h.parcels).toHaveLength(1);
    expect(h.parcels[0]).toMatchObject({
      receiptId: r.receipt.id,
      orderNumber: o.orderNumber,
      day: today,
      outcome: "FULL_RETURN",
      pieces: { good: 1, damaged: 2, missing: 0, wrong: 0 },
      value: 2400,
      corrected: true,
      earlierReturns: 0,
    });
    expect(h.parcels[0]!.items).toEqual([expect.objectContaining({ good: 1, damaged: 2 })]);

    // The day range holds it too, and every day of the range is there, oldest first.
    const range = await returnsHistory({ from: today, to: today }, viewer());
    expect(range.days.map((d) => d.day)).toEqual([today]);
    expect(range.parcels.map((p) => p.orderId)).toContain(o.id);
    expect(range.days[0]!.parcels).toBe(range.totals.parcels);
  });

  it("a parcel only scanned back (quick receipt) is listed as scanned, not inspected", async () => {
    const o = await shipped(1);
    await changeOrderStatus(o.id, { status: "CANCELLED", note: "Customer refused" }, owner);
    const batch = await createBatch(owner, "RETURN");
    await recordScan(batch.id, owner, { code: o.orderNumber, clientScanId: key().replace(/[^A-Za-z0-9_-]/g, "") });
    await confirmBatch(batch.id, owner);

    const h = await returnsHistory({ from: today, to: today, q: o.orderNumber }, viewer());
    expect(h.parcels).toEqual([expect.objectContaining({ key: `scan:${o.id}`, receiptId: null, outcome: "SCANNED", day: today })]);
  });

  it("flags a phone that keeps sending parcels back", async () => {
    const phone = `0178${Date.now().toString().slice(-7)}`;
    const first = await shipped(1, { phone });
    await receiveAll(first.id, { good: 1 });
    const second = await shipped(1, { phone });
    await receiveAll(second.id, { good: 1 });

    const h = await returnsHistory({ from: today, to: today, q: phone }, viewer());
    expect(h.parcels.map((p) => p.orderId)).toEqual([second.id, first.id]);
    expect(h.parcels.find((p) => p.orderId === second.id)!.earlierReturns).toBe(1);
    expect(h.parcels.find((p) => p.orderId === first.id)!.earlierReturns).toBe(0);
    expect(h.insights.customers).toEqual([expect.objectContaining({ phone, parcels: 2 })]);
  });

  it("a parcel received with pieces still out waits on the customer until it is settled", async () => {
    const o = await shipped(2);
    await receiveAll(o.id, { good: 1, wrong: 1 });
    const h = await returnsHistory({ from: today, to: today }, viewer());
    expect(h.waiting.find((w) => w.orderId === o.id)).toMatchObject({ orderNumber: o.orderNumber, items: [expect.objectContaining({ wrong: 1, missing: 0 })] });

    // The piece comes back later: received again, nothing is waiting.
    await receiveAll(o.id, { good: 1 });
    expect((await returnsHistory({ from: today, to: today }, viewer())).waiting.map((w) => w.orderId)).not.toContain(o.id);
  });

  it("hides money from a viewer without payments.read, and refuses a range that is backwards or too long", async () => {
    const o = await shipped(1);
    await receiveAll(o.id, { good: 1 });
    const noMoney = { adminId: owner, permissions: permissionsForRole("OWNER").filter((p) => p !== "payments.read") };
    const h = await returnsHistory({ from: today, to: today, q: o.orderNumber }, noMoney);
    expect(h.parcels[0]).toMatchObject({ value: null, returnCharge: null });
    expect(h.totals).toMatchObject({ value: null, returnCharge: null });

    await expect(returnsHistory({ from: "2026-12-05", to: "2026-12-01" }, viewer())).rejects.toMatchObject({ statusCode: 400, details: { code: "BAD_RANGE" } });
    await expect(returnsHistory({ from: "2026-01-01", to: "2026-12-01" }, viewer())).rejects.toMatchObject({ statusCode: 400, details: { code: "RANGE_TOO_LONG" } });
  });
});
