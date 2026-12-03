import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { cleanupFixtures, createStockedProduct, ownerId, RUN } from "../../test-fixtures";
import { fixHistoryGaps, stockDataHealth } from "./data-health.service";

// Stock page phase 2 (owner 2026-12-02): every store checks itself — stock = the sum of its history. Asif Zone had 66
// sizes made on 7 Aug whose opening stock was never written to the history (stock 0, history −8 after selling all 8).
// "Fix history" writes the missing opening line on the day the size was made: stock and the books don't change.

const CSRF = "vitest-csrf";
let owner = "";
let staff = "";

beforeAll(async () => {
  owner = await ownerId();
  staff = (await prisma.adminUser.create({ data: { name: `Vitest health staff ${RUN}`, email: `health-${RUN}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
});
afterAll(async () => {
  await prisma.adminUser.deleteMany({ where: { id: staff } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

const as = (adminId: string, role: "OWNER" | "STAFF") => (r: request.Test) =>
  r.set("Cookie", [`access_token=${signAccessToken({ adminId, role })}`, `csrf_token=${CSRF}`]).set("X-CSRF-Token", CSRF);

describe("stock data health", () => {
  it("finds a size whose opening stock is missing from its history, and fixing it changes nothing but the history", async () => {
    const { variants } = await createStockedProduct({ stocks: [3] });
    const v = variants[0]!;
    // the old way (a size made in August, before costing): stock set on the product, nothing in the history
    await prisma.productVariant.update({ where: { id: v.id }, data: { stock: { increment: 8 }, createdAt: new Date("2026-08-07T06:00:00Z") } });

    const before = await stockDataHealth();
    const gap = before.historyGaps.find((g) => g.variantId === v.id);
    expect(gap).toMatchObject({ stock: 11, history: 3, missing: 8, fixable: true });
    expect(before.ok).toBe(false);

    const { fixed } = await fixHistoryGaps([v.id], { adminId: owner });
    expect(fixed).toBe(1);
    const row = await prisma.productVariant.findUniqueOrThrow({ where: { id: v.id }, select: { stock: true, createdAt: true } });
    expect(row.stock).toBe(11); // stock unchanged
    const line = await prisma.stockMovement.findFirstOrThrow({ where: { variantId: v.id, reason: "IMPORT", note: { contains: "history" } } });
    expect(line.change).toBe(8);
    expect(line.createdAt.getTime()).toBeLessThanOrEqual(row.createdAt.getTime()); // dated when the size was made
    expect((await stockDataHealth()).historyGaps.some((g) => g.variantId === v.id)).toBe(false);
    // fixing again does nothing
    expect((await fixHistoryGaps([v.id], { adminId: owner })).fixed).toBe(0);
  });

  it("a size with MORE in its history than in stock is not 'fixed' by writing history — it needs a count", async () => {
    const { variants } = await createStockedProduct({ stocks: [5] });
    await prisma.productVariant.update({ where: { id: variants[0]!.id }, data: { stock: { decrement: 2 } } });
    const gap = (await stockDataHealth()).historyGaps.find((g) => g.variantId === variants[0]!.id);
    expect(gap).toMatchObject({ missing: -2, fixable: false });
    expect((await fixHistoryGaps([variants[0]!.id], { adminId: owner })).fixed).toBe(0);
  });

  it("anyone who sees stock reads the health; only the owner fixes history", async () => {
    const { variants } = await createStockedProduct({ stocks: [1] });
    await prisma.productVariant.update({ where: { id: variants[0]!.id }, data: { stock: { increment: 1 }, createdAt: new Date("2026-08-07T06:00:00Z") } });
    const read = await as(staff, "STAFF")(request(app).get("/api/v1/finance/stock/health"));
    expect(read.status).toBe(200);
    expect(Array.isArray(read.body.historyGaps)).toBe(true);
    const denied = await as(staff, "STAFF")(request(app).post("/api/v1/finance/stock/health/fix-history")).send({ variantIds: [variants[0]!.id] });
    expect(denied.status).toBe(403);
    const ok = await as(owner, "OWNER")(request(app).post("/api/v1/finance/stock/health/fix-history")).send({ variantIds: [variants[0]!.id] });
    expect(ok.status).toBe(200);
    expect(ok.body.fixed).toBe(1);
  });
});
