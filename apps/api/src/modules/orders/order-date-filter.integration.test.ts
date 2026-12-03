import { describe, it, expect, afterAll } from "vitest";
import { businessDate, orderListQuerySchema, shiftDay } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getTimezone } from "../../domain/config/commerce-settings";
import { cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { listOrders } from "./order.service";

// Orders › Filters "Placed from / to" (found 2026-12-02): a day means that whole day in the store's calendar. "To 2 Dec"
// coerced to 2 Dec 00:00 UTC (6 am in Dhaka) and left out the rest of the day — a one-day range found nothing.

afterAll(async () => {
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("Placed from / to", () => {
  it("a day is the whole store day: today's order is found by from = to = today, and not by yesterday or tomorrow", async () => {
    const { variants } = await createStockedProduct({ stocks: [3] });
    const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
    const today = businessDate(new Date(), await getTimezone());
    const ids = async (from: string, to: string) => (await listOrders(orderListQuerySchema.parse({ dateFrom: from, dateTo: to, pageSize: "100", search: order.orderNumber }))).items.map((o) => o.id);
    expect(await ids(today, today)).toContain(order.id);
    expect(await ids(shiftDay(today, -1), shiftDay(today, -1))).not.toContain(order.id);
    expect(await ids(shiftDay(today, 1), shiftDay(today, 1))).not.toContain(order.id);
  });
});
