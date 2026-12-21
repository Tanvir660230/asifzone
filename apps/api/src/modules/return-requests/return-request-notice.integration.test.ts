import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { createReturnRequest } from "./return-request.service";

// A customer's return / exchange request reaches staff on the bell, with what they asked for.

const titles: string[] = [];
afterAll(async () => {
  await prisma.notification.deleteMany({ where: { type: "order.return_requested", title: { in: titles } } });
  await cleanupFixtures();
});

describe("a new return or exchange request", () => {
  it("puts one entry on the bell: the order, the swap asked for and the reason", async () => {
    const product = await createStockedProduct({ stocks: [5, 5] });
    const order = await placeOrder([{ variantId: product.variants[0]!.id, quantity: 1 }]);
    await prisma.order.update({ where: { id: order.id }, data: { status: "DELIVERED" } });
    const title = `Exchange request on ${order.orderNumber}`;
    titles.push(title);
    await createReturnRequest(order.customerId!, { orderId: order.id, type: "EXCHANGE", reason: "Wrong size", note: null, orderItemId: order.items[0]!.id, requestedVariantId: product.variants[1]!.id });
    const rows = await prisma.notification.findMany({ where: { type: "order.return_requested", title } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.link).toBe("/admin/return-requests");
    expect(rows[0]!.body).toContain(`→ ${product.variants[1]!.size}/`);
    expect(rows[0]!.body).toContain("Wrong size");
  });
});
