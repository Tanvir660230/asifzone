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

  it("GET /api/v1/finance/stock/buy-plan answers for anyone who sees stock", async () => {
    const cookie = [`access_token=${signAccessToken({ adminId: await ownerId(), role: "OWNER" })}`];
    const res = await request(app).get("/api/v1/finance/stock/buy-plan?days=5&pieces=30").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ coverDays: 5, pieces: 30 });
    expect(Array.isArray(res.body.lines)).toBe(true);
  });
});
