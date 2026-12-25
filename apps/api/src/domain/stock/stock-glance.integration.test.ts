import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { adjustVariantStock } from "../../modules/inventory/inventory.service";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder, stockOf } from "../../test-fixtures";
import { listStockItems } from "./stock-items.service";
import { stockGlance } from "./stock-glance.service";

// The whole shop's stock in one read: pieces, worth, where they are, and what moved each day. The test database holds
// other rows, so every check compares the figures before and after what this test did.

let admin = "";
beforeAll(async () => { admin = await ownerId(); });
afterAll(async () => { await cleanupFixtures(); });


const cost = { canSeeCost: true };
async function stocked(stocks: number[], costPrice: number | null) {
  const { product, variants } = await createStockedProduct({ stocks, basePrice: 1500 });
  await prisma.product.update({ where: { id: product.id }, data: { costPrice } });
  return variants.map((v) => v.id);
}

describe("stockGlance", () => {
  it("G-1: counts every piece on the shelf, kept for orders included, and what is free", async () => {
    const before = await stockGlance(cost);
    const [a] = await stocked([5, 3], 900);
    await placeOrder([{ variantId: a!, quantity: 2 }]);
    const after = await stockGlance(cost);
    expect(after.pieces.onShelf - before.pieces.onShelf).toBe(8);
    expect(after.pieces.forOrders - before.pieces.forOrders).toBe(2);
    expect(after.pieces.freeToSell - before.pieces.freeToSell).toBe(6);
  });

  it("G-2: before costing starts the worth comes from each product's cost price; a product without one is counted, not hidden", async () => {
    const before = await stockGlance(cost);
    expect(before.worth!.basis).toBe("COST_PRICE");
    await stocked([4], 900);
    await stocked([3], null);
    const after = await stockGlance(cost);
    expect(after.worth!.cost - before.worth!.cost).toBe(3600);
    expect(after.worth!.sells - before.worth!.sells).toBe(7 * 1500);
    expect(after.worth!.piecesWithoutCost - before.worth!.piecesWithoutCost).toBe(3);
    // profit is only claimed on pieces whose cost is known
    expect(after.worth!.margin - before.worth!.margin).toBe(4 * 600);
  });

  it("G-3: nothing about cost without costing.read", async () => {
    const r = await stockGlance({ canSeeCost: false });
    expect(r.worth).toBeNull();
    expect(Object.values(r.places).every((p) => p.cost === null)).toBe(true);
  });

  it("G-4: a piece moves shelf → packed → courier → coming back, and is never in two places", async () => {
    const [a] = await stocked([6], 900);
    const o = await placeOrder([{ variantId: a!, quantity: 2 }]);
    const at = async () => { const g = await stockGlance(cost); return { shelf: g.pieces.onShelf, packed: g.places.packed.pieces, courier: g.places.courier.pieces, back: g.places.comingBack.pieces, owned: g.owned.pieces }; };
    const start = await at();
    const set = (data: object) => prisma.order.update({ where: { id: o.id }, data });
    await set({ status: "PACKED" });
    const packed = await at();
    expect([packed.shelf - start.shelf, packed.packed - start.packed]).toEqual([-2, 2]);
    await set({ status: "SHIPPED" });
    const out = await at();
    expect([out.packed - start.packed, out.courier - start.courier]).toEqual([0, 2]);
    await set({ status: "CANCELLED" });
    const back = await at();
    expect([back.courier - start.courier, back.back - start.back]).toEqual([0, 2]);
    // reported coming back longer ago than the store waits: said as late, still counted once
    const lateBefore = (await stockGlance(cost)).places.comingBack.late;
    await set({ statusChangedAt: new Date(Date.now() - (lateBefore.days + 1) * 86_400_000) });
    expect((await stockGlance(cost)).places.comingBack.late.pieces - lateBefore.pieces).toBe(2);
    expect((await at()).back).toBe(back.back);
    // wherever it is, it is still the shop's
    expect(new Set([start.owned, packed.owned, out.owned, back.owned]).size).toBe(1);
  });

  it("G-5: each day adds up: last night + came in − sold + back ± other = tonight", async () => {
    const [a] = await stocked([0], 900);
    const before = await stockGlance(cost);
    await adjustVariantStock(a!, 10, "RESTOCK", admin, "lot");
    await placeOrder([{ variantId: a!, quantity: 3 }]);
    await adjustVariantStock(a!, -1, "DAMAGED", admin, "torn");
    const g = await stockGlance(cost);
    const today = g.days[0]!;
    const was = before.days[0]!;
    expect([today.cameIn - was.cameIn, today.sold - was.sold, today.back - was.back, today.other - was.other]).toEqual([10, 3, 0, -1]);
    expect(today.left - was.left).toBe(6);
    expect(await stockOf(a!)).toBe(6);
    for (let i = 0; i < g.days.length - 1; i++) {
      const d = g.days[i]!;
      expect(g.days[i + 1]!.left + d.cameIn - d.sold + d.back + d.other).toBe(d.left);
    }
  });

  it("G-7: each product's sizes in catalog order, adding up to the product", async () => {
    const [a] = await stocked([2, 0, 5], 900);
    const g = await stockGlance(cost);
    const row = g.products.find((p) => p.sizes.some((s) => s.variantId === a))!;
    expect(row.sizes.map((s) => s.onShelf)).toEqual([2, 0, 5]);
    expect([row.onShelf, row.cost]).toEqual([7, 6300]);
    expect(g.products.reduce((n, p) => n + p.onShelf, 0)).toBe(g.pieces.onShelf);
    const list = await listStockItems({ q: row.sizes[0]!.sku, limit: 50 }, cost);
    expect(list.items.find((i) => i.variantId === a)!.worth).toBe(1800);
  });

  it("G-8: the sizes to act on match the list's own filters", async () => {
    const g = await stockGlance(cost);
    const { counts } = await listStockItems({ limit: 1 }, cost);
    expect(g.attention).toEqual({ owed: counts.NEEDS_FILL, out: counts.OUT, low: counts.LOW });
    expect(g.places.shelf.pieces + g.places.packed.pieces + g.places.courier.pieces + g.places.comingBack.pieces).toBe(g.owned.pieces);
  });

  it("G-6: over HTTP it needs inventory.read, and refuses a silly number of days", async () => {
    const get = (q = "") => request(app).get(`/api/v1/finance/stock/glance${q}`).set("Cookie", [`access_token=${signAccessToken({ adminId: admin, role: "OWNER" as never })}`]);
    const ok = await get("?days=7");
    expect(ok.status).toBe(200);
    expect(ok.body.days).toHaveLength(7);
    expect((await get("?days=5000")).status).toBe(400);
    expect((await request(app).get("/api/v1/finance/stock/glance")).status).toBe(401);
  });
});
