import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { cycleSuggestions } from "./cycle-count";

// Owner 2026-12-19: "stock vul gunay vul hoy, but thik ei stock ea thake" — the books often say a piece isn't here when it
// is. A parcel packed while the books had none is the proof: on the shelf (stock + pieces on orders not yet packed) fell
// below zero, so the books are too low. That item goes to the top of today's count; nothing is changed by itself.

afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("count list: packed more than the stock showed", () => {
  it("lists an item packed past its stock first, and leaves an item merely sold ahead of stock without that reason", async () => {
    const packedPast = (await createStockedProduct({ stocks: [1] })).variants[0]!.id;
    const soldAhead = (await createStockedProduct({ stocks: [1] })).variants[0]!.id;

    // Both sold 2 with 1 in the books (always-sell) → stock −1.
    const a = await placeOrder([{ variantId: packedPast, quantity: 1 }]);
    const b = await placeOrder([{ variantId: soldAhead, quantity: 1 }]);
    await prisma.productVariant.updateMany({ where: { id: { in: [packedPast, soldAhead] } }, data: { stock: -1 } });
    // One parcel was packed: its piece left the shelf although the books had none for it.
    await prisma.order.update({ where: { id: a.id }, data: { status: "PACKED" } });
    await prisma.order.update({ where: { id: b.id }, data: { status: "CONFIRMED" } });

    const list = await cycleSuggestions();
    const packed = list.find((s) => s.variantId === packedPast);
    const ahead = list.find((s) => s.variantId === soldAhead);
    expect(packed?.reasons).toContain("Packed more than the stock showed");
    expect(ahead?.reasons ?? []).not.toContain("Packed more than the stock showed");
    expect(list.findIndex((s) => s.variantId === packedPast)).toBeLessThan(list.findIndex((s) => s.variantId === soldAhead));
    // Nothing is corrected by itself.
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: packedPast } })).stock).toBe(-1);
  });
});
