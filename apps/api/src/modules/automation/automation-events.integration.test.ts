import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { recordManualPayment } from "../../domain/payments/payment-ledger.service";
import { generateOrderNumber } from "../../lib/order-number";
import { createReturnRequest } from "../return-requests/return-request.service";
import { createRule, listRules, listRuns, previewRule, restoreRuleRevision, runRulesForEvent, updateRule } from "./automation.service";

// Rules that do more (docs/RULES.md): money in and a return asked as starts, pieces and own tags as conditions, own tags as a step.

const mark = `evt${Date.now()}`;
const orderTag = `${mark}-o`;
const customerTag = `${mark}-c`;
let ownerId: string;
let customerId: string;
const orderIds: string[] = [];
const ruleIds: string[] = [];

beforeAll(async () => {
  ownerId = (await prisma.adminUser.create({ data: { name: `${mark} OWNER`, email: `${mark}@example.test`, passwordHash: "x", role: "OWNER" } })).id;
  customerId = (await prisma.customer.create({ data: { name: `${mark} Customer`, phone: `018${String(Date.now()).slice(-8)}` } })).id;
  await prisma.ownTag.createMany({
    data: [
      { id: orderTag, name: "Paid first", colour: "green", usedOn: "orders", position: 900 },
      { id: customerTag, name: "Bulk buyer", colour: "blue", usedOn: "customers", position: 901 },
    ],
  });
  await prisma.automationRule.updateMany({ where: { name: { not: { startsWith: mark } } }, data: { enabled: false } });
});

afterAll(async () => {
  await prisma.configRevision.deleteMany({ where: { scope: "automation-rules", entityId: { in: ruleIds } } });
  await prisma.automationRule.deleteMany({ where: { id: { in: ruleIds } } });
  await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: orderIds } } });
  await prisma.notification.deleteMany({ where: { type: "order.return_requested", title: { contains: mark } } });
  await prisma.returnRequest.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.customer.deleteMany({ where: { id: customerId } });
  await prisma.ownTag.deleteMany({ where: { id: { in: [orderTag, customerTag] } } });
  await prisma.adminUser.deleteMany({ where: { id: ownerId } });
});

async function makeOrder(over: { quantity?: number; status?: "PENDING" | "DELIVERED"; customer?: boolean } = {}) {
  const o = await prisma.order.create({
    data: {
      orderNumber: generateOrderNumber(),
      paymentMethod: "COD",
      status: over.status ?? "PENDING",
      customerId: over.customer === false ? null : customerId,
      customerName: `${mark} Customer`,
      customerPhone: "01800000000",
      shippingDivision: "Dhaka",
      shippingDistrict: "Dhaka",
      shippingArea: "Uttara",
      shippingAddressLine: "House 1",
      subtotal: 1500,
      total: 1500,
      items: { create: { variantId: `${mark}-v`, productNameSnapshot: mark, sizeSnapshot: "M", colorSnapshot: "Black", skuSnapshot: mark, priceSnapshot: 1500, quantity: over.quantity ?? 1 } },
    },
  });
  orderIds.push(o.id);
  return o;
}

async function rule(input: Parameters<typeof createRule>[0]) {
  const r = await createRule({ ...input, name: `${mark} ${input.name}` }, ownerId);
  ruleIds.push(r.id);
  return r;
}

/** What the rules were told about an order. */
const told = (orderId: string) => prisma.outboxEvent.findMany({ where: { consumer: "automation-rules", aggregateId: orderId } });
const placed = (orderId: string) => runRulesForEvent({ orderId, trigger: "PLACED", statusTo: null, eventKey: `placed:${orderId}` });

describe("rules: money in", () => {
  it("runs when staff record the customer's own payment, and tags the order; a second delivery does nothing", async () => {
    const r = await rule({ name: "paid", trigger: "PAID", conditions: {}, actions: [{ type: "tag", on: "order", tagId: orderTag }] });
    const o = await makeOrder();
    const { payment } = await recordManualPayment(o.id, { amount: 500, kind: "MANUAL", method: "bKash" }, ownerId);
    const [event, ...more] = await told(o.id);
    expect(more).toEqual([]);
    const job = event!.payload as { orderId: string; trigger: "PAID"; statusTo: null; eventKey: string };
    expect(job).toMatchObject({ trigger: "PAID", eventKey: `paid:${payment!.id}` });
    expect(await runRulesForEvent(job)).toBe("sent");
    expect(await runRulesForEvent(job)).toBe("skipped");
    expect(await prisma.orderOwnTag.findMany({ where: { orderId: o.id } })).toMatchObject([{ tagId: orderTag, addedById: ownerId }]);
    expect((await listRuns({ ruleId: r.id }))[0]).toMatchObject({ outcome: "DONE", detail: ["Tagged the order Paid first"] });
    const preview = await previewRule({ trigger: "PAID", conditions: {} });
    expect(preview.examples.map((e) => e.id)).toContain(o.id);
    await updateRule(r.id, { enabled: false });
  });

  it("is told nothing when no rule waits for money, nor about the courier's return charge", async () => {
    const quiet = await makeOrder();
    await recordManualPayment(quiet.id, { amount: 100, kind: "MANUAL" }, ownerId);
    expect(await told(quiet.id)).toEqual([]);

    const r = await rule({ name: "paid 2", trigger: "PAID", conditions: {}, actions: [{ type: "alert", title: mark }] });
    const back = await makeOrder();
    await prisma.order.update({ where: { id: back.id }, data: { status: "RETURNED" } });
    await recordManualPayment(back.id, { amount: 100, kind: "RETURN_CHARGE", via: "COURIER" }, ownerId);
    expect(await told(back.id)).toEqual([]);
    await updateRule(r.id, { enabled: false });
  });
});

describe("rules: a return asked", () => {
  it("runs when the customer asks", async () => {
    const r = await rule({ name: "asked", trigger: "RETURN_ASKED", conditions: {}, actions: [{ type: "note", text: "Call them first" }] });
    const o = await makeOrder({ status: "DELIVERED" });
    const request = await createReturnRequest(customerId, { orderId: o.id, type: "RETURN", reason: mark } as never);
    const [event] = await told(o.id);
    expect(event).toMatchObject({ eventType: "order.return_requested.v1", eventKey: `return:${request.id}` });
    expect(await runRulesForEvent(event!.payload as never)).toBe("sent");
    expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, note: { contains: "Call them first" } } })).toBe(1);
    expect((await previewRule({ trigger: "RETURN_ASKED", conditions: {} })).examples.map((e) => e.id)).toContain(o.id);
    await updateRule(r.id, { enabled: false });
  });
});

describe("rules: pieces and tags", () => {
  it("counts the pieces of the whole order and tags the customer", async () => {
    const r = await rule({ name: "bulk", trigger: "PLACED", conditions: { minPieces: 10 }, actions: [{ type: "tag", on: "customer", tagId: customerTag }] });
    expect(r.summary).toBe("10 pieces or more");
    const small = await makeOrder({ quantity: 9 });
    const big = await makeOrder({ quantity: 10 });
    expect(await placed(small.id)).toBe("skipped");
    expect(await placed(big.id)).toBe("sent");
    expect(await prisma.customerOwnTag.count({ where: { customerId, tagId: customerTag } })).toBe(1);
    const nobody = await makeOrder({ quantity: 12, customer: false });
    await placed(nobody.id);
    expect((await listRuns({ orderId: nobody.id }))[0]).toMatchObject({ outcome: "FAILED", detail: ["Tag skipped: the order isn't linked to a customer"] });
    await updateRule(r.id, { enabled: false });
  });

  it("looks for a tag on the order, and says its name", async () => {
    const r = await rule({ name: "tagged", trigger: "STATUS", statusTo: "PACKED", conditions: { tagId: orderTag }, actions: [{ type: "note", text: "x" }] });
    expect((await listRules()).find((x) => x.id === r.id)?.summary).toBe("tagged Paid first");
    const without = await makeOrder();
    const having = await makeOrder();
    await prisma.orderOwnTag.create({ data: { orderId: having.id, tagId: orderTag } });
    const packed = (orderId: string) => runRulesForEvent({ orderId, trigger: "STATUS", statusTo: "PACKED", eventKey: `status:${orderId}` });
    expect(await packed(without.id)).toBe("skipped");
    expect(await packed(having.id)).toBe("sent");
    await updateRule(r.id, { enabled: false });
  });

  it("refuses a tag that isn't there, or isn't for that place, and a status on a rule that has none", async () => {
    const base = { name: `${mark} bad`, trigger: "PAID" as const, conditions: {} };
    const tag = (on: "order" | "customer", tagId: string) => [{ type: "tag" as const, on, tagId }];
    await expect(createRule({ ...base, actions: tag("order", "nope") }, ownerId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(createRule({ ...base, actions: tag("order", customerTag) }, ownerId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(createRule({ ...base, conditions: { tagId: "nope" }, actions: tag("order", orderTag) }, ownerId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(createRule({ ...base, statusTo: "PACKED", actions: tag("order", orderTag) }, ownerId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(createRule({ ...base, actions: [{ type: "hold", hours: 2 }] }, ownerId)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("puts back a rule whose start was changed", async () => {
    const r = await rule({ name: "back", trigger: "PAID", conditions: {}, actions: [{ type: "note", text: "x" }] });
    await updateRule(r.id, { trigger: "STATUS", statusTo: "PACKED" });
    const change = await prisma.configRevision.findFirstOrThrow({ where: { scope: "automation-rules", entityId: r.id }, orderBy: { createdAt: "desc" } });
    expect(await restoreRuleRevision(change.id, ownerId)).toMatchObject({ trigger: "PAID", statusTo: null });
  });
});
