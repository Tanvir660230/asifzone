import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { PERMISSIONS, needsRecount, permissionsForRole } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder, purgeFinanceTables, RUN } from "../../test-fixtures";
import type { FinanceActor } from "../finance/finance-audit";
import { getFinanceContext } from "../finance/finance-context";
import { ensureCommerceAccounting } from "../finance/commerce-setup.service";
import { ensurePurchasingAccounting } from "../finance/purchasing-setup.service";
import { updateBusinessSettings } from "../finance/chart.service";
import { postOpeningBalances, saveOpeningInventory } from "../finance/opening-balances.service";
import { approveCutover, draftCutover, postCutover } from "../finance/inventory-cutover.service";
import { cycleSuggestions } from "./cycle-count";

// Count sessions (owner 2026-12-02): count on a phone into a draft (+1 / −1 / a typed number, each tap once by its id),
// staff blind, the owner or a manager makes it final — only then do stock and the books change, with what moved since
// each line was counted carried over.

const CSRF = "vitest-csrf";
let ownerAdmin = "";
let staffAdmin = "";
let OWNER: FinanceActor;
let cap = "";
let capProduct = "";
let capL = "";
let shirt = "";

function as(role: "OWNER" | "STAFF") {
  const adminId = role === "OWNER" ? ownerAdmin : staffAdmin;
  const cookie = [`access_token=${signAccessToken({ adminId, role })}`, `csrf_token=${CSRF}`];
  const auth = (r: request.Test) => r.set("Cookie", cookie).set("X-CSRF-Token", CSRF);
  const base = "/api/v1/finance/stock/count-sessions";
  return {
    create: (body: object) => auth(request(app).post(base)).send(body),
    get: (id: string) => auth(request(app).get(`${base}/${id}`)),
    list: () => auth(request(app).get(base)),
    ops: (id: string, ops: object[]) => auth(request(app).post(`${base}/${id}/ops`)).send({ ops }),
    line: (id: string, variantId: string, body: object) => auth(request(app).patch(`${base}/${id}/lines/${variantId}`)).send(body),
    finalize: (id: string) => auth(request(app).post(`${base}/${id}/finalize`)),
    correct: (id: string) => auth(request(app).post(`${base}/${id}/correct`)),
    cancel: (id: string) => auth(request(app).post(`${base}/${id}/cancel`)),
    unknown: (id: string, note: string) => auth(request(app).post(`${base}/${id}/unknown-items`)).send({ note }),
    add: (id: string, body: object) => auth(request(app).post(`${base}/${id}/lines`)).send(body),
  };
}
const stock = async (id: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).stock;
let opSeq = 0;
const op = (variantId: string, change: { delta?: number; setTo?: number; field?: "good" | "damaged" }, id?: string) => ({ id: id ?? `op-${RUN}-${++opSeq}`, variantId, ...change });
const lineOf = (body: { linesView: Array<{ variantId: string }> }, variantId: string) => body.linesView.find((l) => l.variantId === variantId) as Record<string, unknown>;

beforeAll(async () => {
  await purgeFinanceTables();
  ownerAdmin = await ownerId();
  staffAdmin = (await prisma.adminUser.create({ data: { name: `Vitest counter ${RUN}`, email: `counter-${RUN}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
  OWNER = { type: "ADMIN", adminId: ownerAdmin, label: "owner@test", permissions: [...PERMISSIONS] };
  const ctx = await getFinanceContext();
  await ensureCommerceAccounting(OWNER);
  await ensurePurchasingAccounting(OWNER);
  await updateBusinessSettings({ openingDate: "2026-09-01", reason: "books start" }, OWNER);
  const caps = await createStockedProduct({ stocks: [10, 6], basePrice: 900 });
  cap = caps.variants[0]!.id;
  capL = caps.variants[1]!.id;
  capProduct = caps.product.id;
  shirt = (await createStockedProduct({ stocks: [5], basePrice: 500 })).variants[0]!.id;
  await saveOpeningInventory([
    { variantId: cap, sku: "SES-CAP", name: "cap", quantity: 10, unitCost: 100, valuationStatus: "KNOWN", valuationMethod: "SUPPLIER_INVOICE", valuationSource: "INV", valuationDate: "2026-09-01", brandId: ctx.brand.id },
    { variantId: capL, sku: "SES-CAPL", name: "cap L", quantity: 6, unitCost: 100, valuationStatus: "KNOWN", valuationMethod: "SUPPLIER_INVOICE", valuationSource: "INV", valuationDate: "2026-09-01", brandId: ctx.brand.id },
    { variantId: shirt, sku: "SES-SHIRT", name: "shirt", quantity: 5, unitCost: 200, valuationStatus: "KNOWN", valuationMethod: "SUPPLIER_INVOICE", valuationSource: "INV", valuationDate: "2026-09-01", brandId: ctx.brand.id },
  ], OWNER);
  await postOpeningBalances(OWNER);
  await draftCutover({}, OWNER);
  await approveCutover({ acknowledgeMissing: true }, OWNER);
  await postCutover(OWNER);
});

afterAll(async () => {
  await prisma.stockCountSession.deleteMany({ where: { createdById: { in: [ownerAdmin, staffAdmin] }, name: { contains: "Vitest" } } });
  await purgeFinanceTables();
  await prisma.stockCountSession.deleteMany({ where: { createdById: staffAdmin } });
  await prisma.adminUser.deleteMany({ where: { id: staffAdmin } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("recount prompt", () => {
  it("asks again at 5 units or 10 %", () => {
    expect(needsRecount(10, 10)).toBe(false);
    expect(needsRecount(9, 10)).toBe(true); // 10 %
    expect(needsRecount(96, 100)).toBe(false);
    expect(needsRecount(95, 100)).toBe(true); // 5 units
    expect(needsRecount(0, 0)).toBe(false);
  });
});

describe("count session", () => {
  it("staff count a product's sizes blind; taps add up once each, two people included; nothing changes before the final", async () => {
    expect(permissionsForRole("STAFF")).not.toContain("inventory.count_finalize");
    expect(permissionsForRole("MANAGER")).toContain("inventory.count_finalize");
    const staff = as("STAFF");
    const created = await staff.create({ kind: "CUSTOM", productIds: [capProduct], name: `Vitest caps ${RUN}` });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id as string;

    const view = await staff.get(id);
    expect(view.body.linesView.map((l: { variantId: string }) => l.variantId).sort()).toEqual([cap, capL].sort());
    expect(view.body.seesExpected).toBe(false);
    expect(lineOf(view.body, cap)).toMatchObject({ counted: false, expected: null, difference: null, onOrders: null, step: 1 });

    // three +1, one −1, then the same tap resent (lost network) — applied once
    const same = op(cap, { delta: 1 }, `op-${RUN}-resent`);
    expect((await staff.ops(id, [op(cap, { delta: 1 }), op(cap, { delta: 1 }), same, op(cap, { delta: -1 })])).body).toMatchObject({ applied: 4, skipped: 0, lines: [{ variantId: cap, good: 2, damaged: 0, counted: true }] });
    expect((await staff.ops(id, [same])).body).toMatchObject({ applied: 0, skipped: 1, lines: [{ variantId: cap, good: 2 }] });
    // the owner adds 8 on the same item: they add up
    await as("OWNER").ops(id, [op(cap, { delta: 8 })]);
    // a typed number and a damaged piece on the other size
    await staff.ops(id, [op(capL, { setTo: 5 }), op(capL, { delta: 1, field: "damaged" })]);

    const owner = await as("OWNER").get(id);
    expect(owner.body.seesExpected).toBe(true);
    expect(lineOf(owner.body, cap)).toMatchObject({ good: 10, counted: true, expected: 10, difference: 0 });
    expect((lineOf(owner.body, cap).countedBy as string[]).length).toBe(2);
    expect(lineOf(owner.body, capL)).toMatchObject({ good: 5, damaged: 1, expected: 6, difference: -1 });
    expect(await stock(cap)).toBe(10); // a draft changes nothing

    // staff can't make it final
    expect((await staff.finalize(id)).status).toBe(403);
  });

  it("final books the difference (damaged explains a shortfall), carries over a parcel dispatched after the count, and is idempotent", async () => {
    const owner = as("OWNER");
    const id = (await owner.create({ kind: "CUSTOM", variantIds: [shirt], name: `Vitest shirt ${RUN}` })).body.id as string;
    await owner.ops(id, [op(shirt, { setTo: 5 })]); // 5 on the shelf, as expected
    // after the count a parcel leaves: stock 4, nothing reserved → expected now 4
    const o = await placeOrder([{ variantId: shirt, quantity: 1 }]);
    await prisma.order.update({ where: { id: o.id }, data: { courierConsignmentId: `SES-${RUN}`, status: "SHIPPED" } });
    expect(await stock(shirt)).toBe(4);

    const r = await owner.finalize(id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.lines).toEqual([expect.objectContaining({ variantId: shirt, expected: 4, counted: 4, difference: 0, outcome: "NONE" })]);
    expect(await stock(shirt)).toBe(4); // the sale was not a loss

    const again = await owner.finalize(id);
    expect(again.status).toBe(200);
    expect(await stock(shirt)).toBe(4);
    expect((await owner.get(id)).body).toMatchObject({ status: "FINAL" });
    // a final count takes no more taps
    expect((await owner.ops(id, [op(shirt, { delta: 1 })])).status).toBe(409);
  });

  it("a shortfall needs a reason before the final; damaged pieces give it; the stock is corrected", async () => {
    const owner = as("OWNER");
    const id = (await owner.create({ kind: "CUSTOM", variantIds: [capL], name: `Vitest capL ${RUN}` })).body.id as string;
    await owner.ops(id, [op(capL, { setTo: 4 })]); // expected 6 → 2 short, no reason
    const refused = await owner.finalize(id);
    expect(refused.status).toBe(400);
    expect(refused.body.details?.code).toBe("COUNT_REASON");
    await owner.ops(id, [op(capL, { setTo: 2, field: "damaged" })]);
    const r = await owner.finalize(id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.lines[0]).toMatchObject({ expected: 6, counted: 4, difference: -2, outcome: "BOOKED" });
    expect(await stock(capL)).toBe(4);
    const mv = await prisma.stockMovement.findFirst({ where: { variantId: capL, reason: "DAMAGED" }, orderBy: { createdAt: "desc" } });
    expect(mv?.change).toBe(-2);

    // correction: a new draft over the same items, showing what the final booked
    const corr = await owner.correct(id);
    expect(corr.status).toBe(201);
    const cv = await owner.get(corr.body.id);
    expect(cv.body).toMatchObject({ kind: "CORRECTION", status: "DRAFT", correctsId: id });
    expect(lineOf(cv.body, capL)).toMatchObject({ previous: 4, counted: false });
    expect((await owner.correct(corr.body.id)).status).toBe(409); // a draft is edited, not corrected

    // short again: two of the last three counts short → flagged on the next count and first on the cycle list
    const again = (await owner.create({ kind: "CUSTOM", variantIds: [capL], name: `Vitest capL again ${RUN}` })).body.id as string;
    await owner.ops(again, [op(capL, { setTo: 3 })]);
    await owner.line(again, capL, { reason: "LOST" });
    expect((await owner.finalize(again)).status).toBe(200);
    const third = (await owner.create({ kind: "CUSTOM", variantIds: [capL, cap], name: `Vitest capL third ${RUN}` })).body.id as string;
    const tv = await owner.get(third);
    expect(lineOf(tv.body, capL)).toMatchObject({ repeatShort: true, unitCost: 100 });
    expect(lineOf(tv.body, cap)).toMatchObject({ repeatShort: false });
    expect(tv.body.seesCost).toBe(true);
    const blind = await as("STAFF").get(third);
    expect(blind.body.seesCost).toBe(false);
    expect(lineOf(blind.body, capL)).toMatchObject({ unitCost: null });
    const first = (await cycleSuggestions()).find((i) => i.variantId === capL);
    expect(first?.reasons).toContain("Short in 2 of the last 3 counts");
    await owner.cancel(third);
    await owner.cancel(corr.body.id);
    expect((await owner.get(corr.body.id)).body.status).toBe("CANCELLED");
  });

  it("a full count refuses to finish with items not counted; unknown items are kept with the count", async () => {
    const owner = as("OWNER");
    const created = await owner.create({ kind: "FULL", name: `Vitest full ${RUN}` });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    await owner.ops(id, [op(cap, { setTo: 10 })]);
    await owner.unknown(id, "Blue cap, no sticker");
    const r = await owner.finalize(id);
    expect(r.status).toBe(400);
    expect(r.body.details?.code).toBe("COUNT_NOT_FINISHED");
    const v = await owner.get(id);
    expect(v.body.unknownItems).toEqual([expect.objectContaining({ note: "Blue cap, no sticker" })]);
    expect((await owner.list()).body.drafts.some((d: { id: string }) => d.id === id)).toBe(true);
    await owner.cancel(id);
  });

  it("refuses an untracked item and a tap that is neither a change nor a number", async () => {
    const owner = as("OWNER");
    const id = (await owner.create({ kind: "CUSTOM", variantIds: [cap], name: `Vitest refuse ${RUN}` })).body.id as string;
    expect((await owner.ops(id, [{ id: `op-${RUN}-bad`, variantId: cap }])).status).toBe(400);
    expect((await owner.ops(id, [op("not-a-variant", { delta: 1 })])).status).toBe(400);
    await owner.cancel(id);
  });
});

describe("product-wise", () => {
  it("shows how many sizes of a product are missing from the count and adds them all at once", async () => {
    const owner = as("OWNER");
    const id = (await owner.create({ kind: "CUSTOM", variantIds: [cap], name: `Vitest one size ${RUN}` })).body.id as string;
    const before = await owner.get(id);
    expect(before.body.otherSizes).toEqual({ [capProduct]: 1 });
    expect((await owner.add(id, { productIds: [capProduct] })).status).toBe(200);
    const after = await owner.get(id);
    expect(after.body.linesView.map((l: { variantId: string }) => l.variantId).sort()).toEqual([cap, capL].sort());
    expect(after.body.otherSizes).toEqual({});
    expect((await owner.add(id, {})).status).toBe(400);
    await owner.cancel(id);
  });
});

describe("cycle count suggestions", () => {
  it("puts never-counted and below-zero items on the list with their class", async () => {
    const items = await cycleSuggestions();
    const s = items.find((i) => i.variantId === cap);
    expect(s?.cycleClass).toMatch(/^[ABC]$/);
    expect(s?.reasons.length).toBeGreaterThan(0);
  });
});

describe("audit fixes (2026-12-02)", () => {
  let p1 = "";
  let p2 = "";
  beforeAll(async () => {
    p1 = (await createStockedProduct({ stocks: [5], basePrice: 400 })).variants[0]!.id;
    p2 = (await createStockedProduct({ stocks: [6], basePrice: 400 })).variants[0]!.id;
  });

  it("a wrong reason is refused before anything is booked, and fixing it lets the final go through (never stuck)", async () => {
    const owner = as("OWNER");
    const id = (await owner.create({ kind: "CUSTOM", variantIds: [p1], name: `Vitest wrong reason ${RUN}` })).body.id as string;
    await owner.ops(id, [op(p1, { setTo: 7 })]); // 2 over the books…
    await owner.line(id, p1, { reason: "LOST" }); // …with a loss reason
    const refused = await owner.finalize(id);
    expect(refused.status).toBe(400);
    expect(refused.body.details?.code).toBe("COUNT_REASON");
    expect(await stock(p1)).toBe(5);
    expect((await owner.get(id)).body.status).toBe("DRAFT");
    await owner.line(id, p1, { reason: "FOUND" });
    const ok = await owner.finalize(id);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.lines[0]).toMatchObject({ difference: 2, outcome: "BOOKED" });
    expect(await stock(p1)).toBe(7);
  });

  it("a later +1 keeps the figure the books had at the first count, so a sale in between isn't a gain", async () => {
    const owner = as("OWNER");
    const id = (await owner.create({ kind: "CUSTOM", variantIds: [p1], name: `Vitest rebase ${RUN}` })).body.id as string;
    await owner.ops(id, [op(p1, { setTo: 7 })]); // books 7, counted 7
    const o = await placeOrder([{ variantId: p1, quantity: 1 }]);
    await prisma.order.update({ where: { id: o.id }, data: { courierConsignmentId: `REB-${RUN}`, status: "SHIPPED" } }); // books 6
    await owner.ops(id, [op(p1, { delta: 1 })]); // one more found behind the box → 8 counted at the 7 the books had
    const r = await owner.finalize(id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.lines[0]).toMatchObject({ expected: 6, counted: 7, difference: 1 });
  });

  it("damaged pieces explain only as much of a shortfall as they cover", async () => {
    const owner = as("OWNER");
    const id = (await owner.create({ kind: "CUSTOM", variantIds: [p2], name: `Vitest damaged ${RUN}` })).body.id as string;
    await owner.ops(id, [op(p2, { setTo: 3 }), op(p2, { delta: 1, field: "damaged" })]); // 3 short, 1 damaged
    const refused = await owner.finalize(id);
    expect(refused.status).toBe(400);
    expect(refused.body.details?.variantIds).toEqual([p2]);
    await owner.ops(id, [op(p2, { setTo: 3, field: "damaged" })]); // all 3 damaged
    expect((await owner.finalize(id)).status).toBe(200);
    expect(await stock(p2)).toBe(3);
  });

  it("taps while the count is being made final are refused, not lost; a part-booked count can't be cancelled", async () => {
    const owner = as("OWNER");
    const id = (await owner.create({ kind: "CUSTOM", variantIds: [p2], name: `Vitest busy ${RUN}` })).body.id as string;
    await prisma.stockCountSession.update({ where: { id }, data: { status: "FINALIZING" } });
    const tap = await owner.ops(id, [op(p2, { delta: 1 })]);
    expect(tap.status).toBe(409);
    expect(tap.body.details?.code).toBe("COUNT_SESSION_FINALIZING");
    expect((await owner.get(id)).body).toMatchObject({ status: "DRAFT", finalizing: true });
    await prisma.stockCountSession.update({ where: { id }, data: { status: "DRAFT", result: { booked: [{ key: "k", lines: [] }] } } });
    expect((await owner.cancel(id)).status).toBe(409);
    await prisma.stockCountSession.update({ where: { id }, data: { result: {} } });
    expect((await owner.cancel(id)).status).toBe(200);
  });

  it("staff can't open a count that isn't blind, and a correction doesn't show them the books' figure", async () => {
    const staff = as("STAFF");
    const created = await staff.create({ kind: "CUSTOM", variantIds: [p2], blind: false, name: `Vitest unblind ${RUN}` });
    expect(created.status).toBe(201);
    expect((await prisma.stockCountSession.findUniqueOrThrow({ where: { id: created.body.id } })).blind).toBe(true);
    const finalId = (await prisma.stockCountSession.findFirstOrThrow({ where: { name: `Vitest damaged ${RUN}` } })).id;
    const corr = (await as("OWNER").correct(finalId)).body.id as string;
    expect(lineOf((await as("OWNER").get(corr)).body, p2)).toMatchObject({ previous: 3 });
    expect(lineOf((await staff.get(corr)).body, p2)).toMatchObject({ previous: null, expected: null });
    await as("OWNER").cancel(corr);
    await as("OWNER").cancel(created.body.id);
  });
});

describe("adding from the whole shop while counting (owner 2026-12-02: a jacket on the shelf wasn't on the cycle count)", () => {
  it("finds a product not on the count by every word, marks the matching size, adds it, and hides books from a blind counter", async () => {
    const jacket = await createStockedProduct({ stocks: [2, 1, 2], basePrice: 2500 });
    await prisma.product.update({ where: { id: jacket.product.id }, data: { name: `Haven Full-Sleeve Light Ash ${RUN}` } });
    const created = await as("OWNER").create({ kind: "CUSTOM", variantIds: [shirt], name: "Vitest add from shop" });
    const sid = created.body.id as string;
    const base = `/api/v1/finance/stock/count-sessions/${sid}/catalog`;
    const owner = [`access_token=${signAccessToken({ adminId: ownerAdmin, role: "OWNER" })}`];

    const found = await request(app).get(base).query({ q: `light ash full ${RUN} xl` }).set("Cookie", owner);
    expect(found.status).toBe(200);
    const p = found.body.products.find((x: { productId: string }) => x.productId === jacket.product.id);
    expect(p).toMatchObject({ tracked: true });
    expect(p.variants.map((v: { size: string; matches: boolean; onCount: boolean }) => [v.size, v.matches, v.onCount])).toEqual([["M", false, false], ["L", false, false], ["XL", true, false]]);
    // "xl" is the XL only, never the XXL.
    await prisma.productVariant.update({ where: { id: jacket.variants[1]!.id }, data: { size: "XXL" } });
    const exact = await request(app).get(base).query({ q: `light ash ${RUN} xl` }).set("Cookie", owner);
    expect(exact.body.products[0].variants.filter((v: { matches: boolean }) => v.matches).map((v: { size: string }) => v.size)).toEqual(["XL"]);
    expect(p.variants[2].books).toBe(2);

    // A blind counter (staff) sees no book figures.
    const blind = await request(app).get(base).query({ q: `light ash ${RUN}` }).set("Cookie", [`access_token=${signAccessToken({ adminId: staffAdmin, role: "STAFF" })}`]);
    expect(blind.body.products[0].variants.every((v: { books: number | null }) => v.books === null)).toBe(true);

    // Whole product: every size; again: nothing new.
    expect((await as("OWNER").add(sid, { productIds: [jacket.product.id] })).body).toMatchObject({ ok: true, added: 3 });
    expect((await as("OWNER").add(sid, { productIds: [jacket.product.id] })).body).toMatchObject({ added: 0 });
    const again = await request(app).get(base).query({ q: `light ash ${RUN}` }).set("Cookie", owner);
    expect(again.body.products[0].variants.every((v: { onCount: boolean }) => v.onCount)).toBe(true);
    await as("OWNER").cancel(sid);
  });

  it("lists an untracked product (so the counter knows why) but won't add it; an off-sale size with stock comes with its product", async () => {
    const loose = await createStockedProduct({ stocks: [3] });
    await prisma.product.update({ where: { id: loose.product.id }, data: { name: `Loose tee ${RUN}`, trackInventory: false } });
    const hidden = await createStockedProduct({ stocks: [1, 4] });
    await prisma.productVariant.update({ where: { id: hidden.variants[1]!.id }, data: { isActive: false } });
    const sid = (await as("OWNER").create({ kind: "CUSTOM", variantIds: [shirt], name: "Vitest untracked" })).body.id as string;
    const owner = [`access_token=${signAccessToken({ adminId: ownerAdmin, role: "OWNER" })}`];

    const res = await request(app).get(`/api/v1/finance/stock/count-sessions/${sid}/catalog`).query({ q: `loose ${RUN}` }).set("Cookie", owner);
    expect(res.body.products[0]).toMatchObject({ tracked: false });
    expect((await as("OWNER").add(sid, { productIds: [loose.product.id] })).status).toBe(400);

    expect((await as("OWNER").add(sid, { productIds: [hidden.product.id] })).body.added).toBe(2);
    await as("OWNER").cancel(sid);
  });
});
