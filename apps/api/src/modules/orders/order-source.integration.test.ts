import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { getAdminOrderContext, listOrders } from "./order.service";

// Order source (2026-12-08): the admin list and detail say where each order came from.

const RUN = `osrc-${Date.now().toString(36)}`;

afterAll(async () => {
  await prisma.pageView.deleteMany({ where: { sessionId: { startsWith: RUN } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

async function freshOrder() {
  const { variants } = await createStockedProduct({ stocks: [5], basePrice: 500 });
  return placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
}

async function listed(id: string) {
  const { items } = await listOrders({ search: (await prisma.order.findUniqueOrThrow({ where: { id } })).orderNumber, page: 1, pageSize: 20 } as never);
  return items.find((o) => o.id === id);
}

describe("order source", () => {
  it("a website order from a Facebook ad shows Facebook, paid, with the campaign and the ad", async () => {
    const order = await freshOrder();
    const sessionId = `${RUN}-fb`;
    await prisma.pageView.create({
      data: {
        sessionId,
        path: "/lp/haven-full-sleeve?utm_source=facebook&utm_medium=paid&utm_campaign=web_purchase_newvideos&utm_content=fs_e2_water",
        utmSource: "facebook",
        utmMedium: "paid",
        utmCampaign: "web_purchase_newvideos",
        utmContent: "fs_e2_water",
      },
    });
    await prisma.order.update({ where: { id: order.id }, data: { sessionId } });

    const row = await listed(order.id);
    expect(row?.source).toMatchObject({ via: "website", channel: "facebook", paid: true, campaign: "web_purchase_newvideos", content: "fs_e2_water", landingPath: "/lp/haven-full-sleeve" });
    const detail = await getAdminOrderContext(await prisma.order.findUniqueOrThrow({ where: { id: order.id } }));
    expect(detail.source).toMatchObject({ channel: "facebook", paid: true, content: "fs_e2_water" });
  });

  it("a staff order says what the customer told staff; an order with nothing known has no source", async () => {
    const told = await freshOrder();
    await prisma.order.update({ where: { id: told.id }, data: { heardFrom: "TIKTOK", sessionId: null } });
    expect((await listed(told.id))?.source).toMatchObject({ via: "told", channel: "tiktok" });

    const unknown = await freshOrder();
    await prisma.order.update({ where: { id: unknown.id }, data: { sessionId: null, heardFrom: null } });
    expect((await listed(unknown.id))?.source).toBeNull();
  });
});
