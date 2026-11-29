import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, ownerId, stockOf } from "../../test-fixtures";
import { adjustVariantStock } from "./inventory.service";

// A product that sells past its shelf (bought to order) can sit below zero: parcels were booked before the goods came in.
// Goods that then arrive must still be added — adding stock never makes a shortfall worse — while taking stock away
// below zero stays refused.

let admin: string;
beforeAll(async () => {
  admin = await ownerId();
});
afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("restocking a variant that is below zero", () => {
  it("adds the delivery even when the result is still below zero; a removal below zero is refused", async () => {
    const { variants } = await createStockedProduct({ stocks: [0] });
    const v = variants[0]!;
    await prisma.productVariant.update({ where: { id: v.id }, data: { stock: -8 } });

    await adjustVariantStock(v.id, 5, "RESTOCK", admin, "Supplier delivery");
    expect(await stockOf(v.id)).toBe(-3);
    const mv = await prisma.stockMovement.findFirst({ where: { variantId: v.id, reason: "RESTOCK" } });
    expect(mv?.change).toBe(5);

    await expect(adjustVariantStock(v.id, -1, "ADJUSTMENT", admin)).rejects.toThrow(/below zero/);
    expect(await stockOf(v.id)).toBe(-3);

    await adjustVariantStock(v.id, 4, "ADJUSTMENT", admin, "Found");
    expect(await stockOf(v.id)).toBe(1);
  });
});
