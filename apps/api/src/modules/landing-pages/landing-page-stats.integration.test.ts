import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, placeOrder, RUN } from "../../test-fixtures";

// Landing page results (design programme 2026-12-24, ChatGPT consultation 8): the list shows each page's visits and
// orders, so a page that sells and one that doesn't no longer look the same. A visit = a browser session that opened
// the page (an ad's ?fbclid=… is the same page); an order counts for the first landing page its session opened.

const sessions: string[] = [];
afterAll(async () => {
  await prisma.pageView.deleteMany({ where: { sessionId: { in: sessions } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("landing page results", () => {
  it("counts sessions that opened each page and the orders those sessions placed", async () => {
    const { product, variants } = await createStockedProduct({ stocks: [5] });
    const owner = await asOwner();
    const a = (await owner.post("/api/landing-pages", { name: "Stats A", slug: `vt-stats-a-${RUN}`, productId: product.id }).expect(201)).body.page;
    const b = (await owner.post("/api/landing-pages", { name: "Stats B", slug: `vt-stats-b-${RUN}`, productId: product.id }).expect(201)).body.page;

    const s1 = `vt-lp-s1-${RUN}`, s2 = `vt-lp-s2-${RUN}`, s3 = `vt-lp-s3-${RUN}`;
    sessions.push(s1, s2, s3);
    const old = new Date(Date.now() - 40 * 86_400_000);
    await prisma.pageView.createMany({
      data: [
        { sessionId: s1, path: `/lp/${a.slug}?fbclid=x1` },
        { sessionId: s1, path: `/lp/${a.slug}` }, // the same session again: one visit
        { sessionId: s1, path: `/lp/${b.slug}` }, // later in the same session: a visit to B, but the order is A's
        { sessionId: s2, path: `/lp/${a.slug}` },
        { sessionId: s3, path: `/lp/${b.slug}`, createdAt: old }, // outside the period
      ],
    });
    const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
    await prisma.order.update({ where: { id: order.id }, data: { sessionId: s1 } });

    const res = (await owner.get("/api/landing-pages/stats?days=7").expect(200)).body;
    expect(res.days).toBe(7);
    expect(res.pages[a.slug]).toEqual({ visits: 2, orders: 1 });
    expect(res.pages[b.slug]).toEqual({ visits: 1, orders: 0 });
    expect(res.totals.visits).toBeGreaterThanOrEqual(3);
    expect(res.totals.orders).toBeGreaterThanOrEqual(1);
  });

  it("keeps the period within 1-90 days, 7 by default", async () => {
    const owner = await asOwner();
    expect((await owner.get("/api/landing-pages/stats?days=500").expect(200)).body.days).toBe(90);
    expect((await owner.get("/api/landing-pages/stats").expect(200)).body.days).toBe(7);
  });
});
