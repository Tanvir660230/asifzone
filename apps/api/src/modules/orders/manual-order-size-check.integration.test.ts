import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { adminCreateOrderSchema } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, ownerId, trackOrder } from "../../test-fixtures";
import { createManualOrder } from "./order.service";

// Orders › New order › Size check (2026-11-30): what staff measured on the call is kept on the order like the shopper's
// own "Find my size" answers, so returns can be read against height and weight.

let admin: string;
beforeAll(async () => {
  admin = await ownerId();
});
afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

const assist = { heightIn: 65, weightKg: 72, fullerBelly: true, overLayer: false, by: "staff", recommended: "XL", chosen: "XL", accepted: true };

describe("manual order — staff size check", () => {
  it("keeps the staff size check on a single-line order", async () => {
    const { variants } = await createStockedProduct({ stocks: [5], basePrice: 1000 });
    const input = adminCreateOrderSchema.parse({
      items: [{ variantId: variants[0]!.id, quantity: 1 }],
      customerName: "Vitest Size Check",
      customerPhone: "01712345681",
      shippingDivision: "Dhaka",
      shippingDistrict: "Dhaka",
      shippingArea: "Uttara",
      shippingAddressLine: "House 1",
      paymentMethod: "COD",
      sizeAssist: assist,
    });
    const order = await createManualOrder(input, admin);
    trackOrder(order.id);
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { sizeAssist: true } });
    expect(row.sizeAssist).toMatchObject({ heightIn: 65, weightKg: 72, fullerBelly: true, by: "staff", recommended: "XL", chosen: "XL" });
  });

  it("refuses a size check with nonsense numbers", () => {
    const parsed = adminCreateOrderSchema.safeParse({ sizeAssist: { ...assist, heightIn: 300 } });
    expect(parsed.success).toBe(false);
  });
});
