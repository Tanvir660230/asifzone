import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { adjustVariantStock } from "../inventory/inventory.service";

// Owner 2026-12-25: a size of a bought-to-order product (the jackets) that will not be made again sells what is on the
// shelf and then shows sold out; a returned or counted piece puts it back on sale by itself. The other sizes keep selling
// past the shelf. Stored as the variant's TRACKED selling rule over the product's UNLIMITED.

afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

const sellable = async (slug: string, id: string) => {
  const res = await request(app).get(`/api/products/slug/${slug}`);
  expect(res.status).toBe(200);
  expect(JSON.stringify(res.body)).not.toContain("stockPolicy");
  return res.body.product.availability.variants[id] as { sellable: boolean; state: string; maxQuantity: number };
};

describe("sell what is left", () => {
  let owner: Awaited<ReturnType<typeof asOwner>>;
  beforeAll(async () => {
    owner = await asOwner();
  });

  async function jacket(stocks: number[]) {
    const made = await createStockedProduct({ stocks });
    await prisma.product.update({ where: { id: made.product.id }, data: { stockPolicy: "UNLIMITED" } });
    return made;
  }

  it("sells the pieces on the shelf, then sold out, then on sale again when one comes back", async () => {
    const { product, variants } = await jacket([2, 0]);
    const [ending, going] = variants;
    await owner.patch(`/api/products/${product.id}`, { variants: [{ id: ending!.id, stockPolicy: "TRACKED", markedSoldOut: false }, { id: going!.id }] }).expect(200);

    expect(await sellable(product.slug, ending!.id)).toMatchObject({ sellable: true, maxQuantity: 2 });
    expect(await sellable(product.slug, going!.id)).toMatchObject({ sellable: true, maxQuantity: 20 });

    await expect(placeOrder([{ variantId: ending!.id, quantity: 3 }])).rejects.toThrow();
    await placeOrder([{ variantId: ending!.id, quantity: 2 }]);
    expect(await sellable(product.slug, ending!.id)).toMatchObject({ sellable: false, state: "OUT_OF_STOCK" });
    await expect(placeOrder([{ variantId: ending!.id, quantity: 1 }])).rejects.toThrow();
    // the size that is still made sells at zero
    await placeOrder([{ variantId: going!.id, quantity: 1 }]);

    await adjustVariantStock(ending!.id, 1, "ADJUSTMENT", await ownerId(), "came back");
    expect(await sellable(product.slug, ending!.id)).toMatchObject({ sellable: true, maxQuantity: 1 });
  });

  it("a save that doesn't mention the rule keeps it; null puts the size back on the product's rule; history says so", async () => {
    const { product, variants } = await jacket([0]);
    const id = variants[0]!.id;
    await owner.patch(`/api/products/${product.id}`, { variants: [{ id, stockPolicy: "TRACKED" }] }).expect(200);
    await owner.patch(`/api/products/${product.id}`, { variants: [{ id }] }).expect(200);
    expect((await sellable(product.slug, id)).sellable).toBe(false);
    await owner.patch(`/api/products/${product.id}`, { variants: [{ id, stockPolicy: null }] }).expect(200);
    expect((await sellable(product.slug, id)).sellable).toBe(true);
    await expect.poll(async () => JSON.stringify(await prisma.auditLog.findMany({ where: { entityId: product.id } }))).toContain("sells only what is left");
  });

  it("the form can only tighten a size: selling past the shelf stays with the stock page", async () => {
    const { product, variants } = await jacket([0]);
    await owner.patch(`/api/products/${product.id}`, { variants: [{ id: variants[0]!.id, stockPolicy: "UNLIMITED" }] }).expect(400);
  });
});
