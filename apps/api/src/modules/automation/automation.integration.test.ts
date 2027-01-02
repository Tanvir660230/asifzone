import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { generateOrderNumber } from "../../lib/order-number";
import { automationIntents } from "./automation.intents";
import { createRule, deleteRule, listRuns, previewRule, runRulesForEvent, updateRule } from "./automation.service";
import { describeConditions, ruleMatches, type OrderFacts } from "./automation.rules";

// Rules (ERP redesign 2026-12-17, blueprint §6): "when / if / then" for orders, run after commit, every run logged.

const tag = `rule${Date.now()}`;
let ownerId: string;
let staffId: string;
const orderIds: string[] = [];
const ruleIds: string[] = [];

beforeAll(async () => {
  const mk = (role: "OWNER" | "STAFF") =>
    prisma.adminUser.create({ data: { name: `${tag} ${role}`, email: `${tag}-${role}@example.test`, passwordHash: "x", role } });
  ownerId = (await mk("OWNER")).id;
  staffId = (await mk("STAFF")).id;
  // Other suites' rules must not run here.
  await prisma.automationRule.updateMany({ where: { name: { not: { startsWith: tag } } }, data: { enabled: false } });
});

afterAll(async () => {
  await prisma.automationRule.deleteMany({ where: { id: { in: ruleIds } } });
  await prisma.workTask.deleteMany({ where: { createdById: { in: [ownerId, staffId] } } });
  await prisma.notification.deleteMany({ where: { type: "automation", body: { contains: tag } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.adminUser.deleteMany({ where: { name: { startsWith: tag } } });
});

async function makeOrder(over: { total?: number; district?: string; phone?: string; paymentMethod?: "COD" | "EPS_PG" } = {}) {
  const total = over.total ?? 1500;
  const o = await prisma.order.create({
    data: {
      orderNumber: generateOrderNumber(),
      paymentMethod: over.paymentMethod ?? "COD",
      customerName: `${tag} Customer`,
      customerPhone: over.phone ?? `017${String(Date.now()).slice(-8)}`,
      shippingDivision: "Dhaka",
      shippingDistrict: over.district ?? "Dhaka",
      shippingArea: "Uttara",
      shippingAddressLine: "House 1",
      subtotal: total,
      total,
    },
  });
  orderIds.push(o.id);
  return o;
}

async function rule(input: Parameters<typeof createRule>[0]) {
  const r = await createRule({ ...input, name: `${tag} ${input.name}` }, ownerId);
  ruleIds.push(r.id);
  return r;
}

const facts = (over: Partial<OrderFacts> = {}): OrderFacts => ({ total: 1500, paymentMethod: "COD", via: "website", fromAd: false, district: "Dhaka", earlierOrders: 0, risk: "low", pieces: 1, tagIds: [], ...over });

describe("rules — matching", () => {
  it("every condition given must hold; an unknown fact fails its condition", () => {
    expect(ruleMatches({}, facts())).toBe(true);
    expect(ruleMatches({ minTotal: 3000 }, facts({ total: 2999 }))).toBe(false);
    expect(ruleMatches({ minTotal: 3000, dhaka: "outside" }, facts({ total: 3000, district: "Rajshahi" }))).toBe(true);
    expect(ruleMatches({ payment: ["PREPAID"] }, facts())).toBe(false);
    expect(ruleMatches({ customer: "new" }, facts({ earlierOrders: 2 }))).toBe(false);
    expect(ruleMatches({ risk: "medium" }, facts({ risk: "high" }))).toBe(true);
    expect(ruleMatches({ risk: "medium" }, facts({ risk: null }))).toBe(false);
    expect(ruleMatches({ via: ["chat"] }, facts({ via: null }))).toBe(false);
    expect(describeConditions({ minTotal: 3000, payment: ["COD"], dhaka: "outside" }, "BDT")).toBe("৳3,000 or more, cash on delivery, outside Dhaka");
  });

  it("refuses a rule that can't run: no status for a status rule, a hold after the call, a person who isn't an admin", async () => {
    await expect(createRule({ name: `${tag} x`, trigger: "STATUS", conditions: {}, actions: [{ type: "note", text: "x" }] }, ownerId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(createRule({ name: `${tag} x`, trigger: "STATUS", statusTo: "SHIPPED", conditions: {}, actions: [{ type: "hold", hours: 2 }] }, ownerId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(createRule({ name: `${tag} x`, trigger: "PLACED", conditions: {}, actions: [{ type: "assign_calls", adminId: "nobody" }] }, ownerId)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("rules — running", () => {
  it("records an intent only when an enabled rule waits for the event", async () => {
    const o = await makeOrder();
    const none = await prisma.$transaction((tx) => automationIntents(tx, { orderId: o.id, trigger: "STATUS", statusTo: "RETURNED", historyId: "h1" }));
    expect(none).toEqual([]);
    const r = await rule({ name: "big outside", trigger: "PLACED", conditions: { minTotal: 3000, dhaka: "outside" }, actions: [{ type: "note", text: "Call first" }] });
    const one = await prisma.$transaction((tx) => automationIntents(tx, { orderId: o.id, trigger: "PLACED" }));
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ consumer: "automation-rules", eventKey: `placed:${o.id}` });
    await updateRule(r.id, { enabled: false });
  });

  it("a matching new order gets the task, the call owner, the hold, the note and the alert — once, however often it is delivered", async () => {
    const r = await rule({
      name: "big COD outside Dhaka",
      trigger: "PLACED",
      conditions: { minTotal: 3000, payment: ["COD"], dhaka: "outside" },
      actions: [
        { type: "task", title: "Ask for the delivery charge first", assigneeId: staffId, due: "today" },
        { type: "assign_calls", adminId: staffId },
        { type: "hold", hours: 2, note: "advance first" },
        { type: "note", text: "Big COD outside Dhaka" },
        { type: "alert", title: `Big COD ${tag}` },
      ],
    });
    const match = await makeOrder({ total: 4200, district: "Rajshahi" });
    const miss = await makeOrder({ total: 4200, district: "Dhaka" });

    expect(await runRulesForEvent({ orderId: match.id, trigger: "PLACED", statusTo: null, eventKey: `placed:${match.id}` })).toBe("sent");
    expect(await runRulesForEvent({ orderId: match.id, trigger: "PLACED", statusTo: null, eventKey: `placed:${match.id}` })).toBe("skipped");
    expect(await runRulesForEvent({ orderId: miss.id, trigger: "PLACED", statusTo: null, eventKey: `placed:${miss.id}` })).toBe("skipped");

    const tasks = await prisma.workTask.findMany({ where: { subjectId: match.id } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ title: "Ask for the delivery charge first", assigneeId: staffId, subjectType: "ORDER", createdById: ownerId });
    const after = await prisma.order.findUniqueOrThrow({ where: { id: match.id }, include: { statusHistory: true } });
    expect(after.confirmationAssigneeId).toBe(staffId);
    expect(after.followUpAt).not.toBeNull();
    expect(after.callAttempts).toBe(0); // a rule's hold is not a call
    expect(after.statusHistory.some((h) => h.note?.includes("Big COD outside Dhaka"))).toBe(true);
    expect(await prisma.notification.count({ where: { type: "automation", title: { contains: tag } } })).toBe(1);

    const runs = await listRuns({ ruleId: r.id });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ orderId: match.id, outcome: "DONE" });
    expect(runs[0]!.detail).toHaveLength(5);
    await updateRule(r.id, { enabled: false });
  });

  it("an action that no longer fits is skipped and logged; the rest still run", async () => {
    const r = await rule({ name: "hold and note", trigger: "PLACED", conditions: {}, actions: [{ type: "hold", hours: 1 }, { type: "note", text: "Checked by a rule" }] });
    const o = await makeOrder();
    await prisma.order.update({ where: { id: o.id }, data: { status: "CONFIRMED" } });
    await runRulesForEvent({ orderId: o.id, trigger: "PLACED", statusTo: null, eventKey: `placed:${o.id}` });
    const [run] = await listRuns({ ruleId: r.id });
    expect(run).toMatchObject({ outcome: "PARTLY" });
    expect(String((run!.detail as string[])[0])).toMatch(/^Hold skipped/);
    await deleteRule(r.id);
    expect(await prisma.automationRun.count({ where: { ruleId: r.id } })).toBe(0);
  });

  it("a status rule runs for that status only", async () => {
    const r = await rule({ name: "delivered thanks", trigger: "STATUS", statusTo: "DELIVERED", conditions: {}, actions: [{ type: "task", title: "Ask for a review", role: "STAFF", due: "tomorrow" }] });
    const o = await makeOrder();
    const shipped = await prisma.$transaction((tx) => automationIntents(tx, { orderId: o.id, trigger: "STATUS", statusTo: "SHIPPED", historyId: "h-s" }));
    expect(shipped).toEqual([]);
    expect(await runRulesForEvent({ orderId: o.id, trigger: "STATUS", statusTo: "DELIVERED", eventKey: "status:h-d" })).toBe("sent");
    expect(await prisma.workTask.count({ where: { subjectId: o.id, title: "Ask for a review", role: "STAFF" } })).toBe(1);
    await updateRule(r.id, { enabled: false });
  });

  it("the preview counts last month's orders the rule would have met", async () => {
    await makeOrder({ total: 9100, district: "Khulna" });
    const p = await previewRule({ trigger: "PLACED", conditions: { minTotal: 9000, dhaka: "outside" } });
    expect(p.matched).toBeGreaterThanOrEqual(1);
    expect(p.looked).toBeGreaterThanOrEqual(p.matched);
    expect(p.summary).toBe("৳9,000 or more, outside Dhaka");
  });
});
