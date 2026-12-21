import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { createGuestExchangeRequest, guestExchangeOptions } from "./guest-exchange.service";

// A shopper without an account asks for an exchange from the order page: the order number and the phone on the order
// are the proof it is theirs (the same check as Track your order). The request lands in the same review queue as an
// account holder's; nothing is approved, booked or charged here.

const CSRF = "vitest-csrf";
const post = (path: string, body: unknown) =>
  request(app).post(`/api/return-requests/guest${path}`).set("Cookie", [`csrf_token=${CSRF}`]).set("X-CSRF-Token", CSRF).send(body as object);

async function deliveredOrder() {
  const product = await createStockedProduct({ stocks: [5, 5, 0] });
  const order = await placeOrder([{ variantId: product.variants[0]!.id, quantity: 1 }]);
  await prisma.order.update({ where: { id: order.id }, data: { status: "DELIVERED" } });
  return { order, product };
}

afterAll(async () => {
  await cleanupFixtures();
});

describe("exchange request without an account", () => {
  it("a delivered order offers the product's other sizes, sold-out ones included, and never the size already bought", async () => {
    const { order, product } = await deliveredOrder();
    const o = await guestExchangeOptions(order.orderNumber, order.customerPhone);
    expect(o).toMatchObject({ eligible: true, blocked: null, request: null });
    expect(o.items).toHaveLength(1);
    expect(o.items[0]!.orderItemId).toBe(order.items[0]!.id);
    expect(o.items[0]!.options.map((v) => v.variantId).sort()).toEqual([product.variants[1]!.id, product.variants[2]!.id].sort());
  });

  it("the request is saved for staff to review, against the order's own customer", async () => {
    const { order, product } = await deliveredOrder();
    const res = await post("", { orderNumber: order.orderNumber, phone: order.customerPhone, reason: "Wrong size", note: "Need one size up", orderItemId: order.items[0]!.id, requestedVariantId: product.variants[1]!.id });
    expect(res.status).toBe(201);
    expect(res.body.request).toMatchObject({ type: "EXCHANGE", status: "PENDING", requestedSizeSnapshot: product.variants[1]!.size });
    const row = await prisma.returnRequest.findFirstOrThrow({ where: { orderId: order.id } });
    expect(row).toMatchObject({ customerId: order.customerId, type: "EXCHANGE", status: "PENDING", orderItemId: order.items[0]!.id, requestedVariantId: product.variants[1]!.id, exchangeOrderId: null });

    // Asked once: the page now shows the request and offers no second one.
    const again = await guestExchangeOptions(order.orderNumber, order.customerPhone);
    expect(again).toMatchObject({ eligible: false, blocked: "REQUEST_OPEN" });
    expect(again.request).toMatchObject({ status: "PENDING", type: "EXCHANGE" });
    await expect(createGuestExchangeRequest({ orderNumber: order.orderNumber, phone: order.customerPhone, reason: "Wrong size", note: null, orderItemId: order.items[0]!.id, requestedVariantId: product.variants[2]!.id })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("the wrong phone gets the same answer as an order that does not exist", async () => {
    const { order, product } = await deliveredOrder();
    const body = { orderNumber: order.orderNumber, phone: "01700000009", reason: "Wrong size", orderItemId: order.items[0]!.id, requestedVariantId: product.variants[1]!.id };
    const wrong = await post("", body);
    const missing = await post("", { ...body, orderNumber: "ORD-00000000-NOPE00" });
    expect(wrong.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(wrong.body.error).toBe(missing.body.error);
    expect((await post("/options", { orderNumber: order.orderNumber, phone: "01700000009" })).status).toBe(404);
    expect(await prisma.returnRequest.count({ where: { orderId: order.id } })).toBe(0);
  });

  it("an order still on its way cannot be exchanged yet", async () => {
    const product = await createStockedProduct({ stocks: [5, 5] });
    const order = await placeOrder([{ variantId: product.variants[0]!.id, quantity: 1 }]);
    const o = await guestExchangeOptions(order.orderNumber, order.customerPhone);
    expect(o).toMatchObject({ eligible: false, blocked: "NOT_DELIVERED", items: [] });
    const res = await post("", { orderNumber: order.orderNumber, phone: order.customerPhone, reason: "Wrong size", orderItemId: order.items[0]!.id, requestedVariantId: product.variants[1]!.id });
    expect(res.status).toBe(400);
  });

  it("a size from another order's item, or the same size again, is refused", async () => {
    const { order, product } = await deliveredOrder();
    const other = await deliveredOrder();
    const base = { orderNumber: order.orderNumber, phone: order.customerPhone, reason: "Wrong size" };
    expect((await post("", { ...base, orderItemId: other.order.items[0]!.id, requestedVariantId: product.variants[1]!.id })).status).toBe(400);
    expect((await post("", { ...base, orderItemId: order.items[0]!.id, requestedVariantId: product.variants[0]!.id })).status).toBe(400);
    expect((await post("", { ...base, orderItemId: order.items[0]!.id })).status).toBe(400);
  });
});
