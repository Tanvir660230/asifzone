import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { PERMISSIONS, permissionsForRole } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { cleanupFixtures, createStockedProduct, ownerId, purgeFinanceTables, RUN } from "../../test-fixtures";
import type { FinanceActor } from "../finance/finance-audit";
import { getFinanceContext } from "../finance/finance-context";
import { ensureCommerceAccounting } from "../finance/commerce-setup.service";
import { syncCommerce } from "../finance/commerce-accounting.service";
import { ensurePurchasingAccounting } from "../finance/purchasing-setup.service";
import { updateBusinessSettings } from "../finance/chart.service";
import { postOpeningBalances, saveOpeningInventory } from "../finance/opening-balances.service";
import { approveCutover, draftCutover, postCutover } from "../finance/inventory-cutover.service";

// Goods in (owner 2026-12-15): a supplier's delivery counted in on the stock-count screen — what was asked for, what came
// good and damaged, the price per piece; stock and the supplier's bill change only at Done, once, however often it is
// pressed. Before costing is live (Tahafi) Done restocks and bills the goods on the inventory account; once it is live
// (Asif Zone, Nasihamart) it posts a goods receipt and a bill matched to it.

const CSRF = "vitest-csrf";
let ownerAdmin = "";
let staffAdmin = "";
let OWNER: FinanceActor;
let jacketProduct = "";
let M = "";
let L = "";
let XL = "";

function as(role: "OWNER" | "STAFF") {
  const adminId = role === "OWNER" ? ownerAdmin : staffAdmin;
  const cookie = [`access_token=${signAccessToken({ adminId, role })}`, `csrf_token=${CSRF}`];
  const auth = (r: request.Test) => r.set("Cookie", cookie).set("X-CSRF-Token", CSRF);
  const gi = "/api/v1/finance/stock/goods-in";
  const cs = "/api/v1/finance/stock/count-sessions";
  return {
    start: (body: object) => auth(request(app).post(gi)).send(body),
    list: () => auth(request(app).get(gi)),
    edit: (id: string, body: object) => auth(request(app).patch(`${gi}/${id}`)).send(body),
    lines: (id: string, lines: object[]) => auth(request(app).put(`${gi}/${id}/lines`)).send({ lines }),
    finish: (id: string, body: object = {}) => auth(request(app).post(`${gi}/${id}/finish`)).send(body),
    get: (id: string) => auth(request(app).get(`${cs}/${id}`)),
    counts: () => auth(request(app).get(cs)),
    ops: (id: string, ops: object[]) => auth(request(app).post(`${cs}/${id}/ops`)).send({ ops }),
    finalize: (id: string) => auth(request(app).post(`${cs}/${id}/finalize`)),
  };
}
const stock = async (id: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).stock;
let opSeq = 0;
const op = (variantId: string, change: { delta?: number; setTo?: number; field?: "good" | "damaged" }) => ({ id: `gi-${RUN}-${++opSeq}`, variantId, ...change });
const lineOf = (body: { linesView: Array<{ variantId: string }> }, variantId: string) => body.linesView.find((l) => l.variantId === variantId) as Record<string, unknown> | undefined;

beforeAll(async () => {
  await purgeFinanceTables();
  ownerAdmin = await ownerId();
  staffAdmin = (await prisma.adminUser.create({ data: { name: `Vitest receiver ${RUN}`, email: `receiver-${RUN}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
  OWNER = { type: "ADMIN", adminId: ownerAdmin, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  await ensurePurchasingAccounting(OWNER);
  await updateBusinessSettings({ openingDate: "2026-09-01", reason: "books start" }, OWNER);
  const jackets = await createStockedProduct({ stocks: [1, 0, 0], basePrice: 1500 });
  jacketProduct = jackets.product.id;
  [M, L, XL] = jackets.variants.map((v) => v.id) as [string, string, string];
});

afterAll(async () => {
  await prisma.stockCountSession.deleteMany({ where: { createdById: { in: [ownerAdmin, staffAdmin] } } });
  await purgeFinanceTables();
  await prisma.adminUser.deleteMany({ where: { id: staffAdmin } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

let id = "";
describe("goods in before stock costing is live (simple mode)", () => {

  it("starts from what was asked for; the receiver counts it like a stock count, sees asked-for vs came, and nothing changes before Done", async () => {
    const owner = as("OWNER");
    const staff = as("STAFF");
    // receiving needs purchasing.receive (as Bought does); the bill needs ap.manage too
    const started = await owner.start({ supplierName: `YG ${RUN}`, reference: "memo 7", lines: [{ variantId: M, ordered: 5 }, { variantId: L, ordered: 3 }] });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    id = started.body.id;

    // staff count: M 5 good; L 2 good + 1 damaged; an XL that wasn't asked for, scanned in
    const tapped = await staff.ops(id, [op(M, { setTo: 5 }), op(L, { delta: 1 }), op(L, { delta: 1 }), op(L, { field: "damaged", delta: 1 }), op(XL, { delta: 1 })]);
    expect(tapped.status, JSON.stringify(tapped.body)).toBe(200);

    const view = (await staff.get(id)).body;
    expect(view.kind).toBe("RECEIPT");
    expect(view.seesExpected).toBe(true); // never blind: the receiver sees what was asked for
    expect(view.canFinalize).toBe(permissionsForRole("STAFF").includes("purchasing.receive"));
    expect(view.goodsIn).toMatchObject({ supplierName: `YG ${RUN}`, reference: "memo 7", costingLive: false, outcome: null });
    expect(lineOf(view, M)).toMatchObject({ ordered: 5, expected: 5, good: 5, difference: 0 });
    expect(lineOf(view, L)).toMatchObject({ ordered: 3, expected: 3, good: 2, damaged: 1, difference: -1 });
    expect(lineOf(view, XL)).toMatchObject({ ordered: null, expected: null, good: 1 });
    expect(lineOf(view, M)!.onOrders).toBeNull(); // no shelf figures on a goods in

    // it is a goods in, not a count: not on the counts list, and the count's Final refuses it
    expect((await owner.counts()).body.drafts.map((d: { id: string }) => d.id)).not.toContain(id);
    expect((await owner.finalize(id)).status).toBe(409);
    const listed = (await owner.list()).body;
    expect(listed.drafts.find((d: { id: string }) => d.id === id)).toMatchObject({ supplierName: `YG ${RUN}`, ordered: 8, pieces: 8, countedLines: 3 });
    expect(listed.suppliers).toContain(`YG ${RUN}`);
    expect([await stock(M), await stock(L), await stock(XL)]).toEqual([1, 0, 0]);
  });

  it("every number stays editable: the asked-for figure and the price per size", async () => {
    const owner = as("OWNER");
    expect((await owner.lines(id, [{ variantId: L, ordered: 2 }, { variantId: M, price: 810 }, { variantId: L, price: 810 }])).status).toBe(204);
    expect((await as("STAFF").ops(id, [op(M, { delta: -1 })])).status).toBe(200); // a recount: 4 Ms, not 5
    const view = (await owner.get(id)).body;
    expect(lineOf(view, L)).toMatchObject({ ordered: 2, difference: 0, price: 810 });
    expect(lineOf(view, M)).toMatchObject({ good: 4, difference: -1, price: 810 });
    expect(lineOf(view, XL)!.price).toBeNull(); // no catalog cost, never bought before
    expect((await owner.edit(id, { supplierName: `YG Fashion ${RUN}` })).status).toBe(204);
    expect((await owner.get(id)).body.name).toMatch(new RegExp(`^YG Fashion ${RUN} · `));
  });

  it("a bill needs a price on every good piece — the sizes without one are named", async () => {
    const res = await as("OWNER").finish(id, { bill: true });
    expect(res.status).toBe(400);
    expect(res.body.details).toMatchObject({ variantIds: [XL] });
    expect((await as("OWNER").get(id)).body.status).toBe("DRAFT"); // released, still editable
    expect(await stock(M)).toBe(1);
  });

  it("Done: good pieces into stock (damaged never), catalog cost from the price, one bill on the inventory account — once", async () => {
    const owner = as("OWNER");
    await owner.lines(id, [{ variantId: XL, price: 910 }]);
    const done = await owner.finish(id, { bill: true });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ mode: "SIMPLE", supplierName: `YG Fashion ${RUN}`, pieces: 7, damaged: 1, value: 4 * 810 + 2 * 810 + 910, receiptNumber: null });
    expect(done.body.invoiceNumber).toBeTruthy();
    expect([await stock(M), await stock(L), await stock(XL)]).toEqual([1 + 4, 2, 1]);
    expect(Number((await prisma.productVariant.findUniqueOrThrow({ where: { id: XL } })).costPrice)).toBe(910);

    const bill = await prisma.supplierInvoice.findUniqueOrThrow({ where: { id: done.body.invoiceId }, include: { lines: true, supplier: true } });
    expect(bill.status).toBe("POSTED");
    expect(bill.supplier.displayName).toBe(`YG Fashion ${RUN}`);
    expect(bill.supplierRef).toBe("memo 7");
    expect(Number(bill.total)).toBe(6 * 810 + 910); // the damaged L is not billed
    expect(bill.lines.map((l) => [l.lineType, l.quantity === null ? null : Number(l.quantity), Number(l.unitPrice)]).sort()).toEqual([["EXPENSE", 1, 910], ["EXPENSE", 6, 810]]);

    // pressed again: the same outcome, nothing moves twice
    const again = await owner.finish(id, { bill: true });
    expect(again.body.invoiceId).toBe(done.body.invoiceId);
    expect([await stock(M), await stock(L), await stock(XL)]).toEqual([5, 2, 1]);
    expect(await prisma.supplierInvoice.count({ where: { evidence: { startsWith: `goods-in:${id}` } } })).toBe(1);
    // closed now: taps are refused
    expect((await as("STAFF").ops(id, [op(M, { delta: 1 })])).status).toBe(409);
    const view = (await owner.get(id)).body;
    expect(view.status).toBe("FINAL");
    expect(view.goodsIn.outcome.lines).toEqual(expect.arrayContaining([expect.objectContaining({ variantId: L, ordered: 2, good: 2, damaged: 1, price: 810 })]));
    expect((await owner.list()).body.recent.map((r: { id: string }) => r.id)).toContain(id);
  });

  it("without the bill, no price is needed; the next goods in suggests the last price paid", async () => {
    const owner = as("OWNER");
    const started = await owner.start({ supplierName: `Local ${RUN}`, productIds: [jacketProduct] });
    expect(started.status).toBe(201);
    const next = started.body.id as string;
    const view = (await owner.get(next)).body;
    expect(view.linesView).toHaveLength(3); // every size of the product, nothing asked for
    expect(lineOf(view, M)!.price).toBe(810); // last paid
    await owner.ops(next, [op(L, { setTo: 2 })]);
    const done = await owner.finish(next, { bill: false });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ pieces: 2, invoiceId: null, invoiceNumber: null });
    expect(await stock(L)).toBe(4);
  });

  it("Done with nothing good counted is refused", async () => {
    const owner = as("OWNER");
    const empty = (await owner.start({ supplierName: `YG ${RUN}`, lines: [{ variantId: M, ordered: 2 }] })).body.id as string;
    const res = await owner.finish(empty, { bill: false });
    expect(res.status).toBe(400);
    expect(res.body.code ?? res.body.error).toBeTruthy();
  });
});

describe("goods in once stock costing is live", () => {
  beforeAll(async () => {
    const ctx = await getFinanceContext();
    const stocks = await Promise.all([M, L, XL].map(stock));
    await saveOpeningInventory(
      [M, L, XL].map((variantId, i) => ({ variantId, sku: `GI-${i}`, name: `jacket ${i}`, quantity: stocks[i]!, unitCost: 800, valuationStatus: "KNOWN" as const, valuationMethod: "SUPPLIER_INVOICE" as const, valuationSource: "INV", valuationDate: "2026-09-01", brandId: ctx.brand.id })).filter((l) => l.quantity > 0),
      OWNER,
    );
    await postOpeningBalances(OWNER);
    await draftCutover({}, OWNER);
    await approveCutover({ acknowledgeMissing: true }, OWNER);
    await postCutover(OWNER);
  });

  it("posts a goods receipt (good accepted, damaged rejected) and the bill matched to it", async () => {
    const owner = as("OWNER");
    const id = (await owner.start({ supplierName: `YG ${RUN}`, lines: [{ variantId: M, ordered: 3 }] })).body.id as string;
    expect((await owner.get(id)).body.goodsIn.costingLive).toBe(true);
    await owner.ops(id, [op(M, { setTo: 3 }), op(M, { field: "damaged", setTo: 1 })]);
    const before = await stock(M);
    const done = await owner.finish(id, { bill: true });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ mode: "BOOKED", pieces: 3, damaged: 1 });
    expect(done.body.receiptNumber).toBeTruthy();
    expect(await stock(M)).toBe(before + 3);
    const receipt = await prisma.goodsReceipt.findFirstOrThrow({ where: { evidence: `goods-in:${id}:receipt` }, include: { lines: true } });
    expect(receipt.status).toBe("POSTED");
    expect(receipt.lines.map((l) => [l.qtyAccepted, l.qtyRejected, Number(l.unitCost)])).toEqual([[3, 1, 810]]);
    const bill = await prisma.supplierInvoice.findUniqueOrThrow({ where: { id: done.body.invoiceId }, include: { lines: true } });
    expect(bill.status).toBe("POSTED");
    expect(bill.lines.map((l) => [l.lineType, l.goodsReceiptLineId])).toEqual([["STOCK", receipt.lines[0]!.id]]);
    expect(Number(bill.total)).toBe(3 * 810);
  });

  it("every size that came needs a price, bill or not", async () => {
    const owner = as("OWNER");
    const p = await createStockedProduct({ stocks: [0] });
    const id = (await owner.start({ supplierName: `YG ${RUN}`, productIds: [p.product.id] })).body.id as string;
    await owner.ops(id, [op(p.variants[0]!.id, { setTo: 2 })]);
    const res = await owner.finish(id, { bill: false });
    expect(res.status).toBe(400);
    expect(res.body.details).toMatchObject({ variantIds: [p.variants[0]!.id] });
  });
});

// Runs last: the books are open by now (the costing describe posts the opening), so the stock scan runs.
describe("stock with no value, after goods in", () => {
  it("the books don't list billed goods-in pieces as stock with no value; unbilled ones still are", async () => {
    await syncCommerce({ full: true, actor: OWNER });
    const moves = await prisma.stockMovement.findMany({ where: { sourceType: "GoodsIn" }, select: { id: true, sourceId: true } });
    const raised = new Set(
      (await prisma.financeException.findMany({ where: { kind: "UNVALUED_STOCK_RECEIPT", sourceId: { in: moves.map((m) => m.id) } }, select: { sourceId: true } })).map((e) => e.sourceId),
    );
    const billed = moves.filter((m) => m.sourceId === id);
    const unbilled = moves.filter((m) => m.sourceId !== id);
    expect(billed.length).toBeGreaterThan(0);
    expect(unbilled.length).toBeGreaterThan(0);
    expect(billed.filter((m) => raised.has(m.id))).toEqual([]); // its posted bill carries the value
    expect(unbilled.every((m) => raised.has(m.id))).toBe(true); // no bill: still for the owner to decide
  });
});
