import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct } from "../../test-fixtures";

// Settings › New order form (docs/NEW_ORDER_FORM.md): a required part is required whoever sends the order, and the change is in the history.
let before: Prisma.JsonValue = null;
const orderIds: string[] = [];
beforeAll(async () => {
  before = (await prisma.storeSetting.findFirst({ select: { newOrderForm: true } }))?.newOrderForm ?? null;
});
afterAll(async () => {
  await prisma.storeSetting.updateMany({ where: { id: "singleton" }, data: { newOrderForm: before ?? Prisma.DbNull } });
  // Left behind, two waiting orders with one name would confuse whoever works the calling list next (the browser tests do).
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("New order form over HTTP", () => {
  it("refuses an order without a required part and makes it once filled in; clearing the setting asks for nothing", async () => {
    const owner = await asOwner();
    const { variants } = await createStockedProduct({ stocks: [5] });
    const order = {
      items: [{ variantId: variants[0]!.id, quantity: 1 }], customerName: "New Order Form", customerPhone: "01712345678",
      shippingDivision: "Dhaka", shippingDistrict: "Dhaka", shippingArea: "", shippingAddressLine: "House 1, Road 2", paymentMethod: "COD",
    };
    const count = () => prisma.order.count({ where: { items: { some: { variantId: variants[0]!.id } } } });

    expect((await owner.patch("/api/settings", { newOrderForm: { parts: { coupon: "must" } } })).status).toBe(400);
    const saved = await owner.patch("/api/settings", { newOrderForm: { parts: { heardFrom: "must" } } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.settings.newOrderForm).toEqual({ parts: { heardFrom: "must" } });

    const missing = await owner.post("/api/orders/admin", order);
    expect(missing.status).toBe(400);
    expect(JSON.stringify(missing.body)).toContain("Fill in: Where did they see us?");
    expect(await count()).toBe(0);
    const first = await owner.post("/api/orders/admin", { ...order, heardFrom: "TIKTOK" });
    expect(first.status).toBe(201);
    orderIds.push(first.body.order.id);

    expect((await owner.patch("/api/settings", { newOrderForm: null })).body.settings.newOrderForm).toBeNull();
    const second = await owner.post("/api/orders/admin", order);
    expect(second.status).toBe(201);
    orderIds.push(second.body.order.id);
    expect(await count()).toBe(2);
  });
});
