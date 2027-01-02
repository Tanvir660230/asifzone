import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nextCallingMoment } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct } from "../../test-fixtures";
import { adjustVariantStock } from "../inventory/inventory.service";
import { createRule, deleteRule, listRules, listRuns, previewRule, updateRule } from "./automation.service";
import { sweepLeadRules, sweepStockRules } from "./automation-sweeps.service";

// Rules that are not about an order (docs/RULES.md): a product runs low, somebody leaves without ordering.

const mark = `sweep${Date.now()}`;
const MIN = 60_000;
const DAY = 86_400_000;
let ownerId: string;
let categoryId: string;
const ruleIds: string[] = [];
const leadIds: string[] = [];

beforeAll(async () => {
  ownerId = (await prisma.adminUser.create({ data: { name: `${mark} OWNER`, email: `${mark}@example.test`, passwordHash: "x", role: "OWNER" } })).id;
  categoryId = (await prisma.category.create({ data: { name: mark, slug: mark } })).id;
  await prisma.automationRule.updateMany({ where: { name: { not: { startsWith: mark } } }, data: { enabled: false } });
});

afterAll(async () => {
  await prisma.configRevision.deleteMany({ where: { scope: "automation-rules", entityId: { in: ruleIds } } });
  await prisma.automationRule.deleteMany({ where: { id: { in: ruleIds } } });
  await prisma.workTask.deleteMany({ where: { createdById: ownerId } });
  await prisma.notification.deleteMany({ where: { title: { contains: mark } } });
  await prisma.checkoutLead.deleteMany({ where: { id: { in: leadIds } } });
  await cleanupFixtures();
  await prisma.category.deleteMany({ where: { id: categoryId } });
  await prisma.adminUser.deleteMany({ where: { id: ownerId } });
});

async function rule(input: Omit<Parameters<typeof createRule>[0], "name">) {
  const r = await createRule({ ...input, name: `${mark} ${ruleIds.length}` }, ownerId);
  ruleIds.push(r.id);
  return r;
}
/** A product in this suite's own category, low at 5. */
async function product(stocks: number[]) {
  const made = await createStockedProduct({ stocks });
  await prisma.product.update({ where: { id: made.product.id }, data: { categoryId, lowStockThreshold: 5, trackInventory: true } });
  return made;
}
const sell = (variantId: string, n: number) => adjustVariantStock(variantId, -n, "ADJUSTMENT", ownerId);
const inMinutes = (n: number) => new Date(Date.now() + n * MIN);
const tasksOn = (subjectType: string, subjectId: string) => prisma.workTask.findMany({ where: { subjectType, subjectId } });
const runsOf = (ruleId: string) => prisma.automationRun.findMany({ where: { ruleId }, orderBy: { createdAt: "asc" } });

describe("a product runs low", () => {
  it("makes one task for the product, naming its sizes, and is quiet until another runs low", async () => {
    const { product: p, variants } = await product([10, 10, 10]);
    const r = await rule({ trigger: "STOCK_LOW", conditions: { categoryId }, actions: [{ type: "task", title: `${mark} Order more`, due: "today" }] });
    await sweepStockRules(inMinutes(2));
    expect(await runsOf(r.id)).toHaveLength(0);

    await sell(variants[0]!.id, 6);
    await sell(variants[1]!.id, 7);
    await sweepStockRules(inMinutes(2));
    await sweepStockRules(inMinutes(3));
    let tasks = await tasksOn("PRODUCT", p.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.subjectLabel).toBe(p.name);
    expect(tasks[0]!.note).toContain("M, Black: 4 left");
    expect(tasks[0]!.note).toContain("L, Black: 3 left");
    expect(tasks[0]!.note).not.toContain("XL");

    // Selling on while low says nothing new.
    await sell(variants[0]!.id, 1);
    await sweepStockRules(inMinutes(4));
    expect(await tasksOn("PRODUCT", p.id)).toHaveLength(1);

    // The last size runs low later: a new task, for that size only.
    await new Promise((done) => setTimeout(done, 20));
    await sell(variants[2]!.id, 8);
    await prisma.stockMovement.updateMany({ where: { variantId: variants[2]!.id, change: -8 }, data: { createdAt: inMinutes(5) } });
    await sweepStockRules(inMinutes(10));
    tasks = await tasksOn("PRODUCT", p.id);
    expect(tasks).toHaveLength(2);
    const newest = tasks.find((t) => t.note?.includes("XL"))!;
    expect(newest.note).not.toContain("L, Black: 3");

    const log = (await listRuns({ ruleId: r.id }))[0]!;
    expect(log).toMatchObject({ orderId: null, orderNumber: null, subjectType: "PRODUCT", subjectId: p.id, subjectLabel: p.name, outcome: "DONE" });
    await updateRule(r.id, { enabled: false });
  });

  it("the sold-out rule waits for zero; a product that sells past its shelf is left alone", async () => {
    const { product: p, variants } = await product([7]);
    const r = await rule({ trigger: "STOCK_LOW", conditions: { categoryId, soldOut: true }, actions: [{ type: "alert", title: `${mark} Sold out` }] });
    await sell(variants[0]!.id, 4);
    await sweepStockRules(inMinutes(2));
    expect(await runsOf(r.id)).toHaveLength(0);
    await sell(variants[0]!.id, 3);
    await prisma.product.update({ where: { id: p.id }, data: { stockPolicy: "UNLIMITED" } });
    await sweepStockRules(inMinutes(2));
    expect(await runsOf(r.id)).toHaveLength(0);
    await prisma.product.update({ where: { id: p.id }, data: { stockPolicy: "TRACKED" } });
    await sweepStockRules(inMinutes(2));
    expect(await runsOf(r.id)).toHaveLength(1);
    const bell = await prisma.notification.findFirstOrThrow({ where: { title: { startsWith: `${mark} Sold out` } } });
    expect(bell.title).toContain(p.name);
    expect(bell.link).toBe(`/admin/stock?q=${encodeURIComponent(p.name)}`);
    await updateRule(r.id, { enabled: false });
  });

  it("leaves alone what was low before the rule was saved, and what was filled up again", async () => {
    const { variants } = await product([10, 10]);
    await sell(variants[0]!.id, 6);
    await new Promise((done) => setTimeout(done, 20));
    const r = await rule({ trigger: "STOCK_LOW", conditions: { categoryId }, actions: [{ type: "alert", title: `${mark} low` }] });
    await sell(variants[1]!.id, 6);
    await adjustVariantStock(variants[1]!.id, 20, "RESTOCK", ownerId);
    await sweepStockRules(inMinutes(2));
    expect(await runsOf(r.id)).toHaveLength(0);
    await updateRule(r.id, { enabled: false });
  });

  it("only products that sell, when asked; and the preview counts last month", async () => {
    const before = await previewRule({ trigger: "STOCK_LOW", conditions: { categoryId } });
    const { variants } = await product([10]);
    await sell(variants[0]!.id, 6);
    const after = await previewRule({ trigger: "STOCK_LOW", conditions: { categoryId } });
    expect(after.matched - before.matched).toBe(1);
    expect(after.looked).toBeGreaterThanOrEqual(after.matched);
    expect((await previewRule({ trigger: "STOCK_LOW", conditions: { categoryId, minSold: 5 } })).matched).toBe(0);
    expect(after.summary).toBe(`in ${mark}`);
  });
});

describe("somebody leaves without ordering", () => {
  // A moment inside calling hours, whatever the clock says now.
  let open: Date;
  let phoneSeq = 0;
  beforeAll(() => {
    open = nextCallingMoment(new Date(Date.now() + 60 * MIN), "Asia/Dhaka");
  });
  async function lead(over: { value?: number; quantity?: number; district?: string | null; leftAt?: Date } = {}) {
    const at = over.leftAt ?? new Date(open.getTime() - 20 * MIN);
    const l = await prisma.checkoutLead.create({
      data: {
        phone: `017${String(Date.now()).slice(-6)}${String(++phoneSeq).padStart(2, "0")}`,
        name: "Secret Name",
        items: [{ variantId: `${mark}-v`, quantity: over.quantity ?? 1 }],
        value: over.value ?? 3000,
        source: "CHECKOUT",
        shippingDistrict: over.district === undefined ? "Dhaka" : over.district,
        lastActivityAt: at,
        createdAt: at,
        nextCallAt: new Date(at.getTime() + 15 * MIN),
      },
    });
    leadIds.push(l.id);
    return l;
  }

  it("makes one task when it is time to call, for the ones that fit", async () => {
    const r = await rule({ trigger: "LEAD_LEFT", conditions: { minTotal: 2500, dhaka: "outside" }, actions: [{ type: "task", title: `${mark} Call`, due: "today", role: "STAFF" }] });
    const fits = await lead({ district: "Bogura" });
    const small = await lead({ district: "Bogura", value: 900 });
    const unknown = await lead({ district: null });
    await sweepLeadRules(open);
    await sweepLeadRules(new Date(open.getTime() + 15 * MIN));
    const tasks = await tasksOn("LEAD", fits.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ role: "STAFF" });
    // A lead is deleted after 30 days; the task and the log stay, so neither keeps who it was.
    expect(JSON.stringify(tasks[0]) + JSON.stringify(await runsOf(r.id))).not.toMatch(new RegExp(`Secret|${fits.phone}`));
    expect(await tasksOn("LEAD", small.id)).toHaveLength(0);
    expect(await tasksOn("LEAD", unknown.id)).toHaveLength(0);
    await updateRule(r.id, { enabled: false });
  });

  it("not while still shopping, not once called, and not for one who ordered", async () => {
    const r = await rule({ trigger: "LEAD_LEFT", conditions: {}, actions: [{ type: "alert", title: `${mark} left` }] });
    const still = await lead({ leftAt: new Date(open.getTime() - 5 * MIN) });
    const called = await lead();
    await prisma.checkoutLead.update({ where: { id: called.id }, data: { attempts: 1 } });
    const ordered = await lead();
    await prisma.checkoutLead.update({ where: { id: ordered.id }, data: { status: "CONVERTED", outcome: "ORDERED_ONLINE", closedAt: open } });
    await sweepLeadRules(open);
    const ids = (await runsOf(r.id)).map((x) => x.subjectId);
    for (const l of [still, called, ordered]) expect(ids).not.toContain(l.id);
    await updateRule(r.id, { enabled: false });
  });

  it("the preview counts people who stayed away, not the ones who ordered in minutes", async () => {
    const input = { trigger: "LEAD_LEFT" as const, conditions: { minTotal: 7_777_000 } };
    const gone = await lead({ value: 7_777_001, leftAt: new Date(Date.now() - 2 * DAY) });
    const quick = await lead({ value: 7_777_001, leftAt: new Date(Date.now() - 2 * DAY) });
    await prisma.checkoutLead.update({ where: { id: quick.id }, data: { status: "CONVERTED", outcome: "ORDERED_ONLINE", closedAt: new Date(quick.lastActivityAt.getTime() + 3 * MIN) } });
    expect((await previewRule(input)).matched).toBe(1);
    await prisma.checkoutLead.update({ where: { id: gone.id }, data: { status: "CONVERTED", outcome: "ORDERED_BY_STAFF", closedAt: new Date(gone.lastActivityAt.getTime() + 300 * MIN) } });
    expect((await previewRule(input)).matched).toBe(1);
  });
});

describe("what a rule may say", () => {
  it("refuses conditions and steps that belong to orders, and a category that is gone", async () => {
    const alert = [{ type: "alert" as const, title: "x" }];
    await expect(rule({ trigger: "STOCK_LOW", conditions: { minTotal: 5 }, actions: alert })).rejects.toThrow(/doesn't fit/);
    await expect(rule({ trigger: "STOCK_LOW", conditions: {}, actions: [{ type: "sms", text: "hi" }] })).rejects.toThrow(/doesn't fit/);
    await expect(rule({ trigger: "LEAD_LEFT", conditions: {}, actions: [{ type: "sms", text: "hi" }] })).rejects.toThrow(/doesn't fit/);
    await expect(rule({ trigger: "PLACED", conditions: { soldOut: true }, actions: alert })).rejects.toThrow(/doesn't fit/);
    await expect(rule({ trigger: "STOCK_LOW", conditions: { categoryId: "nope" }, actions: alert })).rejects.toThrow(/category/);
  });
  it("is told in words", async () => {
    const r = await rule({ trigger: "STOCK_LOW", conditions: { soldOut: true, minSold: 10 }, actions: [{ type: "alert", title: "x" }] });
    expect((await listRules()).find((x) => x.id === r.id)!.summary).toBe("sold out, 10 or more sold in 30 days");
    await deleteRule(r.id);
  });
});
