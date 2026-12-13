import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { buyPlan } from "./buy-plan.service";

// Stock page phase 4 (owner 2026-12-02): the buy list — owed pieces first, a piece target spread by urgency.

afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("buy plan", () => {
  it("buys what is owed first, and a piece target never drops an order", async () => {
    const owed = await createStockedProduct({ stocks: [0], basePrice: 1450 });
    await prisma.product.update({ where: { id: owed.product.id }, data: { stockPolicy: "UNLIMITED" } });
    await placeOrder([{ variantId: owed.variants[0]!.id, quantity: 2 }]);
    const moving = await createStockedProduct({ stocks: [10] });
    await placeOrder([{ variantId: moving.variants[0]!.id, quantity: 3 }]);

    const plan = await buyPlan({ coverDays: 3 }, { canSeeCost: true });
    const a = plan.lines.find((l) => l.variantId === owed.variants[0]!.id)!;
    expect(a).toMatchObject({ owed: 2 });
    expect(a.suggested).toBeGreaterThanOrEqual(2);
    expect(a.reason).toMatch(/owed to customers/);
    expect(plan.lines.findIndex((l) => l.owed > 0)).toBe(0);

    const tight = await buyPlan({ coverDays: 3, pieces: 1 }, { canSeeCost: true });
    expect(tight.lines.find((l) => l.variantId === owed.variants[0]!.id)?.qty).toBeGreaterThanOrEqual(2);
  });

  it("leaves out a size the owner stopped selling, unless a customer is still owed one", async () => {
    // Tahafi 2026-12-11: Light Ash XL was stopped (marked sold out); the buy list kept asking for it.
    const p = await createStockedProduct({ stocks: [3, 0] });
    await prisma.product.update({ where: { id: p.product.id }, data: { stockPolicy: "UNLIMITED" } });
    const [sold, owed] = [p.variants[0]!, p.variants[1]!];
    await placeOrder([{ variantId: sold.id, quantity: 3 }]);
    await placeOrder([{ variantId: owed.id, quantity: 1 }]);
    await prisma.productVariant.updateMany({ where: { id: { in: [sold.id, owed.id] } }, data: { markedSoldOut: true } });

    const plan = await buyPlan({ coverDays: 30 }, { canSeeCost: true });
    expect(plan.lines.find((l) => l.variantId === sold.id)).toBeUndefined();
    expect(plan.lines.find((l) => l.variantId === owed.id)).toMatchObject({ owed: 1, qty: 1 });
  });

  it("a bulk order is a one-off: it is still owed, but it is not the daily pace", async () => {
    // Tahafi 2026-12-14: a 100-piece wholesale order read as 15 a day on single sizes.
    const p = await createStockedProduct({ stocks: [0] });
    await prisma.product.update({ where: { id: p.product.id }, data: { stockPolicy: "UNLIMITED" } });
    await placeOrder([{ variantId: p.variants[0]!.id, quantity: 12 }]);
    const line = (await buyPlan({ coverDays: 3 }, { canSeeCost: true })).lines.find((l) => l.variantId === p.variants[0]!.id)!;
    expect(line).toMatchObject({ owed: 12, perDay: 0, oneOffPieces: 12, qty: 12 });
    expect(line.reason).toMatch(/12 in bulk or free orders left out/);
  });

  it("a cancellation takes back its own order's day, not the day it happened", async () => {
    const kept = await createStockedProduct({ stocks: [10] });
    const gone = await createStockedProduct({ stocks: [10] });
    for (const v of [kept.variants[0]!, gone.variants[0]!]) {
      const o = await placeOrder([{ variantId: v.id, quantity: 2 }]);
      const fiveDaysAgo = new Date(Date.now() - 5 * 86_400_000);
      await prisma.order.update({ where: { id: o.id }, data: { createdAt: fiveDaysAgo } });
      await prisma.stockMovement.updateMany({ where: { orderId: o.id }, data: { createdAt: fiveDaysAgo } });
      if (v.id === gone.variants[0]!.id) {
        // cancelled today: the 2 come back on the shelf
        await prisma.$transaction([
          prisma.order.update({ where: { id: o.id }, data: { status: "CANCELLED" } }),
          prisma.stockMovement.create({ data: { variantId: v.id, change: 2, reason: "CANCELLATION", orderId: o.id, note: "test cancel" } }),
          prisma.productVariant.update({ where: { id: v.id }, data: { stock: { increment: 2 } } }),
        ]);
      }
    }
    const plan = await buyPlan({ coverDays: 30 }, { canSeeCost: true });
    expect(plan.lines.find((l) => l.variantId === kept.variants[0]!.id)?.perDay).toBeGreaterThan(0);
    // before: day −5 sold 2, today −2 clamped to 0 → it still looked like a seller
    expect(plan.lines.find((l) => l.variantId === gone.variants[0]!.id)).toBeUndefined();
  });

  it("prices a line from the cost price when nothing was bought through a receipt", async () => {
    const p = await createStockedProduct({ stocks: [0] });
    await prisma.product.update({ where: { id: p.product.id }, data: { stockPolicy: "UNLIMITED", costPrice: 910 } });
    await placeOrder([{ variantId: p.variants[0]!.id, quantity: 1 }]);
    const plan = await buyPlan({ coverDays: 1 }, { canSeeCost: true });
    expect(plan.lines.find((l) => l.variantId === p.variants[0]!.id)).toMatchObject({ unitCost: 910, priceFrom: "COST_PRICE" });
    const blind = await buyPlan({ coverDays: 1 }, { canSeeCost: false });
    expect(blind.lines.find((l) => l.variantId === p.variants[0]!.id)).toMatchObject({ unitCost: null, priceFrom: null });
  });

  it("an order booked with the courier but not packed still waits for its piece", async () => {
    const p = await createStockedProduct({ stocks: [0] });
    await prisma.product.update({ where: { id: p.product.id }, data: { stockPolicy: "UNLIMITED" } });
    const o = await placeOrder([{ variantId: p.variants[0]!.id, quantity: 1 }]);
    const before = (await buyPlan({ coverDays: 1 }, { canSeeCost: true })).totals.ordersWaiting;
    expect(before).toBeGreaterThanOrEqual(1);
    await prisma.order.update({ where: { id: o.id }, data: { status: "PROCESSING", courierConsignmentId: `T-${o.id.slice(-8)}` } });
    expect((await buyPlan({ coverDays: 1 }, { canSeeCost: true })).totals.ordersWaiting).toBe(before);
    // packed = off the shelf: no longer waiting for a piece
    await prisma.order.update({ where: { id: o.id }, data: { status: "PACKED" } });
    expect((await buyPlan({ coverDays: 1 }, { canSeeCost: true })).totals.ordersWaiting).toBe(before - 1);
  });

  it("GET /api/v1/finance/stock/buy-plan answers for anyone who sees stock", async () => {
    const cookie = [`access_token=${signAccessToken({ adminId: await ownerId(), role: "OWNER" })}`];
    const res = await request(app).get("/api/v1/finance/stock/buy-plan?days=5&pieces=30").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ coverDays: 5, pieces: 30 });
    expect(Array.isArray(res.body.lines)).toBe(true);
  });
});
