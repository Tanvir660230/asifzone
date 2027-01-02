import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { nextCallingMoment, smsLength } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { generateOrderNumber } from "../../lib/order-number";
import { getProviders } from "../../providers/registry";
import { createRule, listRuns, runRulesForEvent, updateRule } from "./automation.service";
import { deliverRuleSms, requestRuleSms } from "./rule-sms.service";

// The test run has no SMS account.
const sms = vi.hoisted(() => ({ works: true }));
vi.mock("../../providers/registry", async (original) => {
  const real = await original<typeof import("../../providers/registry")>();
  return { ...real, capabilities: () => ({ ...real.capabilities(), sms: sms.works }) };
});

// A rule's SMS to the customer (docs/RULES.md): asked for once, by day, at most two a day per phone, never to a blocked one.

const mark = `rsms${Date.now()}`;
let ownerId: string;
const orderIds: string[] = [];
const ruleIds: string[] = [];
let n = 0;

beforeAll(async () => {
  ownerId = (await prisma.adminUser.create({ data: { name: mark, email: `${mark}@example.test`, passwordHash: "x", role: "OWNER" } })).id;
  await prisma.automationRule.updateMany({ where: { name: { not: { startsWith: mark } } }, data: { enabled: false } });
});

afterAll(async () => {
  await prisma.configRevision.deleteMany({ where: { scope: "automation-rules", entityId: { in: ruleIds } } });
  await prisma.automationRule.deleteMany({ where: { id: { in: ruleIds } } });
  await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.customer.deleteMany({ where: { name: mark } });
  await prisma.adminUser.deleteMany({ where: { id: ownerId } });
});

const newPhone = () => `019${String(Date.now() + n++).slice(-8)}`;
async function makeOrder(phone = newPhone()) {
  const o = await prisma.order.create({
    data: { orderNumber: generateOrderNumber(), paymentMethod: "COD", customerName: "Rahim", customerPhone: phone, shippingDivision: "Dhaka", shippingDistrict: "Dhaka", shippingArea: "Uttara", shippingAddressLine: "House 1", subtotal: 1500, total: 1500 },
  });
  orderIds.push(o.id);
  return o;
}
const asked = (orderId: string) => prisma.outboxEvent.findMany({ where: { consumer: "rule-sms", aggregateId: orderId } });

describe("a rule's SMS", () => {
  it("is asked for once per event, and filled in when sent", async () => {
    const r = await createRule({ name: `${mark} paid`, trigger: "PLACED", conditions: {}, actions: [{ type: "sms", text: "{storeName}: {customerName}, #{orderNumber} {total}" }] }, ownerId);
    ruleIds.push(r.id);
    const o = await makeOrder();
    const event = { orderId: o.id, trigger: "PLACED" as const, statusTo: null, eventKey: `placed:${o.id}` };
    await runRulesForEvent(event);
    await runRulesForEvent(event);
    const [sms, ...more] = await asked(o.id);
    expect(more).toEqual([]);
    expect(String((await listRuns({ ruleId: r.id }))[0]!.detail)).toMatch(/^SMS to the customer/);
    const send = vi.spyOn(getProviders().sms, "send").mockResolvedValue(undefined as never);
    expect(await deliverRuleSms(sms!.payload as never)).toBe("sent");
    expect(send).toHaveBeenCalledWith({ to: o.customerPhone, body: expect.stringContaining(`: Rahim, #${o.orderNumber} 1500`) });
    await prisma.order.update({ where: { id: o.id }, data: { status: "CANCELLED" } });
    expect(await deliverRuleSms(sms!.payload as never)).toBe("skipped"); // cancelled while it waited
    expect(send).toHaveBeenCalledTimes(1);
    send.mockRestore();
    await updateRule(r.id, { enabled: false });
  });

  it("waits for the morning when it comes up at night", async () => {
    const day = await makeOrder();
    const night = await makeOrder();
    const noon = new Date("2027-03-01T06:00:00Z"); // 12:00 in Dhaka
    const late = new Date("2027-03-01T17:30:00Z"); // 23:30 in Dhaka
    expect(await requestRuleSms({ order: day, text: "x", key: `${mark}:day` }, noon)).toBe("SMS to the customer");
    expect(await requestRuleSms({ order: night, text: "x", key: `${mark}:night` }, late)).toContain("morning");
    expect((await asked(day.id))[0]!.availableAt).toEqual(noon);
    expect((await asked(night.id))[0]!.availableAt).toEqual(new Date("2027-03-02T03:00:00Z"));
    expect(nextCallingMoment(late, "Asia/Dhaka", [9, 21])).toEqual(new Date("2027-03-02T03:00:00Z"));
  });

  it("stops at two a day for one phone, over all its orders, even at the same moment", async () => {
    const phone = newPhone();
    const orders = [await makeOrder(phone), await makeOrder(phone), await makeOrder(phone)];
    const results = await Promise.allSettled(orders.map((order, i) => requestRuleSms({ order, text: "x", key: `${mark}:many${i}` })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { statusCode: 400 } });
  });

  it("sends nothing to a blocked customer, and a rule can hold only one SMS", async () => {
    const o = await makeOrder();
    await prisma.customer.create({ data: { name: mark, phone: o.customerPhone, isBlocked: true } });
    await expect(requestRuleSms({ order: o, text: "x", key: `${mark}:blocked` })).rejects.toThrow("blocked");
    expect(await asked(o.id)).toEqual([]);
    const step = { type: "sms" as const, text: "x" };
    await expect(createRule({ name: `${mark} two`, trigger: "PLACED", conditions: {}, actions: [step, step] }, ownerId)).rejects.toThrow();
  });
});

describe("a store without SMS", () => {
  it("says so in the log instead of pretending", async () => {
    sms.works = false;
    const o = await makeOrder();
    await expect(requestRuleSms({ order: o, text: "x", key: `${mark}:none` })).rejects.toThrow("isn't set up");
    sms.works = true;
  });
});

describe("how many SMS a text is", () => {
  it("counts English as 160 and Bangla as 70", () => {
    expect(smsLength("")).toMatchObject({ messages: 0 });
    expect(smsLength("a".repeat(160))).toEqual({ letters: 160, messages: 1, unicode: false });
    expect(smsLength("a".repeat(161)).messages).toBe(2);
    expect(smsLength("{".repeat(81)).messages).toBe(2);
    expect(smsLength("ক".repeat(70))).toEqual({ letters: 70, messages: 1, unicode: true });
    expect(smsLength("ক".repeat(71)).messages).toBe(2);
    expect(smsLength("ক".repeat(135)).messages).toBe(3);
  });
});
