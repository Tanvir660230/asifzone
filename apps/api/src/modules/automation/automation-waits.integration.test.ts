import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { generateOrderNumber } from "../../lib/order-number";
import { createRule, previewRule, restoreRuleRevision, sweepWaitingRules, updateRule } from "./automation.service";
import { statusStays, waitsRunOut } from "./automation.rules";

// Waiting rules (ERP OS W7): "when an order has stayed <status> for N hours". A 15-minute sweep acts once per wait,
// a note or a hold doesn't restart the clock, and leaving and coming back starts a new wait.

const tag = `wait${Date.now()}`;
const H = 3_600_000;
// A total no other order has, so the rules here only ever match this suite's orders.
const TOTAL = 98_000 + (Date.now() % 900);
let ownerId: string;
const orderIds: string[] = [];
const ruleIds: string[] = [];

beforeAll(async () => {
  ownerId = (await prisma.adminUser.create({ data: { name: `${tag} OWNER`, email: `${tag}@example.test`, passwordHash: "x", role: "OWNER" } })).id;
  await prisma.automationRule.updateMany({ where: { name: { not: { startsWith: tag } } }, data: { enabled: false } });
});

afterAll(async () => {
  await prisma.automationRule.deleteMany({ where: { id: { in: ruleIds } } });
  await prisma.configRevision.deleteMany({ where: { scope: "automation-rules", entityId: { in: ruleIds } } });
  await prisma.workTask.deleteMany({ where: { createdById: ownerId } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.adminUser.deleteMany({ where: { id: ownerId } });
});

async function makeOrder(over: { createdAt?: Date; total?: number } = {}) {
  const total = over.total ?? TOTAL;
  const o = await prisma.order.create({
    data: {
      orderNumber: generateOrderNumber(),
      paymentMethod: "COD",
      customerName: `${tag} Customer`,
      customerPhone: `018${String(Date.now()).slice(-8)}`,
      shippingDivision: "Dhaka",
      shippingDistrict: "Dhaka",
      shippingArea: "Uttara",
      shippingAddressLine: "House 1",
      subtotal: total,
      total,
      ...(over.createdAt ? { createdAt: over.createdAt } : {}),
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

const runs = (ruleId: string, orderId: string) => prisma.automationRun.count({ where: { ruleId, orderId } });

describe("waiting rules — the clock", () => {
  it("a stay starts when the order enters the status; repeats of it (a note, a hold) don't restart it", () => {
    const t = (h: number) => new Date(Date.UTC(2026, 11, 1) + h * H);
    const stays = statusStays(
      [
        { status: "PENDING", createdAt: t(0) },
        { status: "PENDING", createdAt: t(3) }, // a note
        { status: "CONFIRMED", createdAt: t(6) },
        { status: "PENDING", createdAt: t(7) }, // back for another call
      ],
      { status: "PENDING", createdAt: t(0) },
    );
    expect(stays.map((s) => [s.status, s.from.getTime(), s.to?.getTime() ?? null])).toEqual([
      ["PENDING", t(0).getTime(), t(6).getTime()],
      ["CONFIRMED", t(6).getTime(), t(7).getTime()],
      ["PENDING", t(7).getTime(), null],
    ]);
    // 4 h in PENDING ran out at t4 (first stay) and t11 (second); the confirmed hour never reached 4.
    expect(waitsRunOut(stays, "PENDING", 4, { from: t(0), to: t(20) }).map((d) => d.getTime())).toEqual([t(4).getTime(), t(11).getTime()]);
    expect(waitsRunOut(stays, "PENDING", 8, { from: t(0), to: t(20) }).map((d) => d.getTime())).toEqual([t(15).getTime()]);
    expect(waitsRunOut(stays, "CONFIRMED", 4, { from: t(0), to: t(20) })).toEqual([]);
    // No history: in its status since it was placed.
    expect(statusStays([], { status: "PACKED", createdAt: t(2) })).toEqual([{ status: "PACKED", from: t(2), to: null }]);
  });

  it("refuses a waiting rule that can't run", async () => {
    const base = { name: "bad", conditions: {}, actions: [{ type: "alert" as const, title: "Late" }] };
    await expect(createRule({ ...base, trigger: "WAITING", statusTo: "PENDING" }, ownerId)).rejects.toThrow(/hours/);
    await expect(createRule({ ...base, trigger: "WAITING", statusTo: "DELIVERED", afterHours: 4 }, ownerId)).rejects.toThrow(/waiting in/);
    await expect(createRule({ ...base, trigger: "STATUS", statusTo: "SHIPPED", afterHours: 4 }, ownerId)).rejects.toThrow(/Only a waiting rule/);
    await expect(createRule({ ...base, trigger: "STATUS", statusTo: "PENDING" }, ownerId)).rejects.toThrow(/can't wait for that status/);
    await expect(createRule({ ...base, trigger: "WAITING", statusTo: "SHIPPED", afterHours: 48, actions: [{ type: "hold", hours: 2 }] }, ownerId)).rejects.toThrow(/not confirmed yet/);
    // Not confirmed after N hours may hold or hand over the calls.
    const ok = await rule({ ...base, name: "pending hold", trigger: "WAITING", statusTo: "PENDING", afterHours: 4, actions: [{ type: "hold", hours: 2 }] });
    expect(ok.afterHours).toBe(4);
    await updateRule(ok.id, { enabled: false });
  });
});

describe("waiting rules — the sweep", () => {
  it("acts once per wait, after the hours, and again only when the order comes back to the status", async () => {
    const r = await rule({
      name: "not confirmed 4h",
      trigger: "WAITING",
      statusTo: "PENDING",
      afterHours: 4,
      conditions: { minTotal: TOTAL, maxTotal: TOTAL },
      actions: [{ type: "note", text: "Still not confirmed" }, { type: "task", title: `${tag} Call again`, due: "today" }],
    });
    const o = await makeOrder();
    const now = Date.now();

    // Not yet: three hours in.
    await sweepWaitingRules(new Date(now + 3 * H));
    expect(await runs(r.id, o.id)).toBe(0);

    // Five hours in: acts, once, however often the sweep runs — its own note doesn't restart the clock.
    await sweepWaitingRules(new Date(now + 5 * H));
    await sweepWaitingRules(new Date(now + 5 * H + 15 * 60_000));
    await sweepWaitingRules(new Date(now + 9.5 * H));
    expect(await runs(r.id, o.id)).toBe(1);
    expect(await prisma.workTask.count({ where: { subjectId: o.id, title: `${tag} Call again` } })).toBe(1);
    expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, note: { contains: "Still not confirmed" } } })).toBe(1);

    // Confirmed, then back to pending: a new wait, which acts again after its own four hours.
    await prisma.orderStatusHistory.create({ data: { orderId: o.id, status: "CONFIRMED", createdAt: new Date(now + 6 * H) } });
    await prisma.orderStatusHistory.create({ data: { orderId: o.id, status: "PENDING", createdAt: new Date(now + 7 * H) } });
    await sweepWaitingRules(new Date(now + 10 * H));
    expect(await runs(r.id, o.id)).toBe(1);
    await sweepWaitingRules(new Date(now + 11.5 * H));
    expect(await runs(r.id, o.id)).toBe(2);

    // An order no longer in the status is left alone.
    await prisma.order.update({ where: { id: o.id }, data: { status: "CONFIRMED" } });
    await prisma.orderStatusHistory.create({ data: { orderId: o.id, status: "CONFIRMED", createdAt: new Date(now + 12 * H) } });
    await sweepWaitingRules(new Date(now + 30 * H));
    expect(await runs(r.id, o.id)).toBe(2);
    await updateRule(r.id, { enabled: false });
  });

  it("a rule doesn't act on waits that ran out before it was saved, nor while switched off", async () => {
    const o = await makeOrder({ createdAt: new Date(Date.now() - 10 * H) });
    const r = await rule({ name: "packed late", trigger: "WAITING", statusTo: "PENDING", afterHours: 2, conditions: { minTotal: TOTAL, maxTotal: TOTAL }, actions: [{ type: "alert", title: `${tag} late` }] });
    // Its two hours ran out eight hours before the rule existed.
    await sweepWaitingRules(new Date());
    expect(await runs(r.id, o.id)).toBe(0);

    const later = await makeOrder();
    await updateRule(r.id, { enabled: false });
    await sweepWaitingRules(new Date(Date.now() + 3 * H));
    expect(await runs(r.id, later.id)).toBe(0);
  });
});

describe("waiting rules — preview and history", () => {
  it("the preview counts orders whose wait ran out in the last 30 days", async () => {
    const total = TOTAL + 1;
    const o = await makeOrder({ total, createdAt: new Date(Date.now() - 20 * H) });
    await prisma.orderStatusHistory.createMany({
      data: [
        { orderId: o.id, status: "PENDING", createdAt: new Date(Date.now() - 20 * H) },
        { orderId: o.id, status: "CONFIRMED", createdAt: new Date(Date.now() - 12 * H) },
      ],
    });
    const cond = { minTotal: total, maxTotal: total };
    const eight = await previewRule({ trigger: "WAITING", statusTo: "PENDING", afterHours: 6, conditions: cond });
    expect(eight.matched).toBe(1);
    expect(eight.examples[0]?.id).toBe(o.id);
    // It was confirmed after eight hours, so a ten-hour wait never ran out.
    expect((await previewRule({ trigger: "WAITING", statusTo: "PENDING", afterHours: 10, conditions: cond })).matched).toBe(0);
  });

  it("the hours are in the rule's history and a put-back restores them", async () => {
    const r = await rule({ name: "shipped long", trigger: "WAITING", statusTo: "SHIPPED", afterHours: 72, enabled: false, conditions: {}, actions: [{ type: "alert", title: "Parcel slow" }] });
    await updateRule(r.id, { afterHours: 96 }, { adminId: ownerId });
    const change = await prisma.configRevision.findFirst({ where: { scope: "automation-rules", entityId: r.id }, orderBy: { createdAt: "desc" } });
    expect(change?.changes).toEqual([{ field: "afterHours", before: 72, after: 96 }]);
    const back = await restoreRuleRevision(change!.id, ownerId);
    expect(back.afterHours).toBe(72);

    // Moving it to a status rule clears the hours; putting that back brings the wait back as it was.
    await updateRule(r.id, { trigger: "STATUS", statusTo: "DELIVERED" }, { adminId: ownerId });
    const moved = await prisma.configRevision.findFirst({ where: { scope: "automation-rules", entityId: r.id }, orderBy: { createdAt: "desc" } });
    const again = await restoreRuleRevision(moved!.id, ownerId);
    expect([again.trigger, again.statusTo, again.afterHours]).toEqual(["WAITING", "SHIPPED", 72]);
  });
});
