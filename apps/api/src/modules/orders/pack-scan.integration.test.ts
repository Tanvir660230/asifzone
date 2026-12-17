import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { updateOrderStatus } from "./order.service";

// Pack scan (Orders audit 2026-11-20): at the packing table a label scan marks its order Packed. Only a confirmed or
// processing order moves; every other code gets a plain answer and nothing changes.

afterAll(async () => {
  await cleanupFixtures();
});

async function orderAt(statuses: Array<"CONFIRMED" | "PROCESSING" | "PACKED" | "SHIPPED">) {
  const { variants } = await createStockedProduct({ stocks: [5] });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
  const admin = await ownerId();
  for (const s of statuses) await updateOrderStatus(order.id, { status: s }, admin);
  return order;
}

const statusOf = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;

describe("POST /api/orders/pack-scan", () => {
  it("a processing order's code marks it Packed, once", async () => {
    const owner = await asOwner();
    const order = await orderAt(["CONFIRMED", "PROCESSING"]);

    const first = await owner.post("/api/orders/pack-scan", { code: order.orderNumber });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ result: "ACCEPTED", orderId: order.id, orderNumber: order.orderNumber, previousStatus: "PROCESSING" });
    expect(await statusOf(order.id)).toBe("PACKED");
    const history = await prisma.orderStatusHistory.findMany({ where: { orderId: order.id, status: "PACKED" } });
    expect(history).toHaveLength(1);
    expect(history[0]!.note).toMatch(/scan/i);

    const again = await owner.post("/api/orders/pack-scan", { code: order.orderNumber.toLowerCase() });
    expect(again.body.result).toBe("ALREADY_PROCESSED");
    expect(await prisma.orderStatusHistory.count({ where: { orderId: order.id, status: "PACKED" } })).toBe(1);
  });

  it("a confirmed order is packed too", async () => {
    const owner = await asOwner();
    const order = await orderAt(["CONFIRMED"]);
    const res = await owner.post("/api/orders/pack-scan", { code: order.orderNumber });
    expect(res.body).toMatchObject({ result: "ACCEPTED", previousStatus: "CONFIRMED" });
    expect(await statusOf(order.id)).toBe("PACKED");
  });

  it("pending, shipped, trashed and unknown codes change nothing", async () => {
    const owner = await asOwner();
    const pending = await orderAt([]);
    const shipped = await orderAt(["CONFIRMED", "SHIPPED"]);
    const trashed = await orderAt(["CONFIRMED", "PROCESSING"]);
    await prisma.order.update({ where: { id: trashed.id }, data: { deletedAt: new Date() } });

    const p = await owner.post("/api/orders/pack-scan", { code: pending.orderNumber });
    expect(p.body.result).toBe("INELIGIBLE");
    expect(p.body.message).toMatch(/confirm/i);
    expect(await statusOf(pending.id)).toBe("PENDING");

    // A shipped order's label at the packing table is a used label — a second copy must not go on a packet.
    const s = await owner.post("/api/orders/pack-scan", { code: shipped.orderNumber });
    expect(s.body.result).toBe("ALREADY_PROCESSED");
    expect(s.body.message).toMatch(/already gone to the courier/);
    expect(await statusOf(shipped.id)).toBe("SHIPPED");

    const t = await owner.post("/api/orders/pack-scan", { code: trashed.orderNumber });
    expect(t.body.result).toBe("INELIGIBLE");
    expect(await statusOf(trashed.id)).toBe("PROCESSING");

    const u = await owner.post("/api/orders/pack-scan", { code: "NOT-A-REAL-CODE-123" });
    expect(u.body.result).toBe("INVALID");
  });

  it("rejects an empty code", async () => {
    const owner = await asOwner();
    expect((await owner.post("/api/orders/pack-scan", { code: "" })).status).toBe(400);
  });
});

// Two-scan pack (print & packing phase 4): the label, then each product sticker. Owner 2026-12-11: a Light Ash XL order
// went out as Dark Ash XL — the check catches the wrong piece, and "send this instead" records the swap on the order.
describe("two-scan pack", () => {
  async function confirmedOrder(lines: Array<[number, number]>, prices = [1200, 1200]) {
    const a = await createStockedProduct({ stocks: [5, 5], basePrice: prices[0] });
    const b = await createStockedProduct({ stocks: [5], basePrice: prices[1] });
    const variants = [...a.variants, ...b.variants];
    const order = await placeOrder(lines.map(([i, quantity]) => ({ variantId: variants[i]!.id, quantity })));
    await updateOrderStatus(order.id, { status: "CONFIRMED" }, await ownerId());
    return { order, variants };
  }

  it("check lists what to pack and changes nothing", async () => {
    const owner = await asOwner();
    const { order, variants } = await confirmedOrder([[0, 2], [1, 1]]);
    const res = await owner.post("/api/orders/pack-scan/check", { code: order.orderNumber });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, orderId: order.id });
    expect(res.body.items.map((i: { variantId: string; quantity: number }) => [i.variantId, i.quantity])).toEqual([[variants[0]!.id, 2], [variants[1]!.id, 1]]);
    expect(res.body.items[0].codes).toContain(variants[0]!.sku);
    expect(await statusOf(order.id)).toBe("CONFIRMED");
  });

  it("packs only when the scanned stickers are exactly the order's items", async () => {
    const owner = await asOwner();
    const { order, variants } = await confirmedOrder([[0, 2]]);
    const [right, wrong] = [variants[0]!.sku, variants[1]!.sku];

    const short = await owner.post("/api/orders/pack-scan", { code: order.orderNumber, items: [right] });
    expect(short.body).toMatchObject({ result: "INELIGIBLE" });
    expect(short.body.mismatch.missing).toEqual([expect.objectContaining({ variantId: variants[0]!.id, quantity: 1 })]);

    const swapped = await owner.post("/api/orders/pack-scan", { code: order.orderNumber, items: [right, wrong.toLowerCase()] });
    expect(swapped.body.mismatch.extra).toEqual([expect.objectContaining({ variantId: variants[1]!.id, quantity: 1 })]);
    expect(await statusOf(order.id)).toBe("CONFIRMED");

    const ok = await owner.post("/api/orders/pack-scan", { code: order.orderNumber, items: [right, right] });
    expect(ok.body).toMatchObject({ result: "ACCEPTED" });
    expect(await statusOf(order.id)).toBe("PACKED");
    expect((await prisma.orderStatusHistory.findFirst({ where: { orderId: order.id, status: "PACKED" } }))!.note).toMatch(/items checked/i);
  });

  it("send this instead: swaps one piece at the same total, recorded as a modification", async () => {
    const owner = await asOwner();
    const { order, variants } = await confirmedOrder([[0, 1]]);
    const res = await owner.post(`/api/orders/${order.id}/pack-swap`, { fromVariantId: variants[0]!.id, toCode: variants[1]!.sku });
    expect(res.status).toBe(200);
    const items = await prisma.orderItem.findMany({ where: { orderId: order.id } });
    expect(items.map((i) => [i.variantId, i.quantity])).toEqual([[variants[1]!.id, 1]]);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).total).toEqual(order.total);
    expect(await prisma.orderModification.count({ where: { orderId: order.id } })).toBe(1);
  });

  it("send this instead is refused when the price differs", async () => {
    const owner = await asOwner();
    const { order, variants } = await confirmedOrder([[0, 1]], [1200, 990]);
    const res = await owner.post(`/api/orders/${order.id}/pack-swap`, { fromVariantId: variants[0]!.id, toCode: variants[2]!.sku });
    expect(res.status).toBe(409);
    expect(res.body.message ?? res.body.error).toMatch(/price/i);
    const items = await prisma.orderItem.findMany({ where: { orderId: order.id } });
    expect(items.map((i) => i.variantId)).toEqual([variants[0]!.id]);
  });
});
