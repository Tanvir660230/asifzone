import { describe, it, expect, afterAll } from "vitest";
import { businessDate, addDays } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getTimezone } from "../config/commerce-settings";
import { cleanupFixtures, createStockedProduct, ownerId } from "../../test-fixtures";
import { addLot, expiringSoon, listLots } from "./stock-lots.service";

afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("expiry lots", () => {
  it("lists what is left of each lot and what expires within 30 days", async () => {
    const owner = await ownerId();
    const today = businessDate(new Date(), await getTimezone());
    const { variants } = await createStockedProduct({ stocks: [12] });
    const v = variants[0]!.id;
    await addLot({ variantId: v, quantity: 10, expiresOn: addDays(today, 20) }, { adminId: owner });
    await addLot({ variantId: v, quantity: 10, expiresOn: addDays(today, 120) }, { adminId: owner });
    const { lots, inLots } = await listLots(v);
    expect(inLots).toBe(12);
    expect(lots.map((l) => l.left)).toEqual([2, 10]);
    const soon = (await expiringSoon(30)).filter((x) => x.variantId === v);
    expect(soon).toEqual([expect.objectContaining({ left: 2, daysLeft: 20 })]);
  });
});
