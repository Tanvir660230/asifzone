import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "../../config/prisma";
import { createOrder } from "../orders/order.service";
import { checkout, cleanupFixtures, createStockedProduct } from "../../test-fixtures";
import { getAdSignals } from "./ad-signals.service";

let variantId: string;
const orderIds: string[] = [];

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [20], basePrice: 900 });
  variantId = variants[0]!.id;
});

afterAll(async () => {
  await prisma.adSignal.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await cleanupFixtures();
});

async function order(metaContext: Record<string, string>) {
  const o = await createOrder(checkout([{ variantId, quantity: 1 }], { customerPhone: "01812345678" }), null, { metaContext });
  orderIds.push(o.id);
  return o;
}

describe("getAdSignals", () => {
  it("counts reports per platform, match coverage, and lists the latest problems with their order number", async () => {
    const before = await getAdSignals(1);
    const a = await order({ clientUserAgent: "Mozilla/5.0", fbc: "fb.1.1733300000000.IwAR0abc", fbp: "fb.1.1733300000000.1" });
    const b = await order({ clientUserAgent: "Mozilla/5.0", gclid: "Cj0KCQiA_signals_1" });
    await prisma.adSignal.createMany({
      data: [
        { orderId: a.id, platform: "META", kind: "DELIVERED", status: "SENT", value: 900 },
        { orderId: a.id, platform: "TIKTOK", kind: "DELIVERED", status: "SENT", test: true, value: 900 },
        { orderId: b.id, platform: "META", kind: "DELIVERED", status: "FAILED", reason: "Meta 500: try again", value: 900 },
        { orderId: b.id, platform: "GOOGLE", kind: "DELIVERED", status: "SKIPPED", reason: "nothing Google can match on", value: 900 },
      ],
    });

    const report = await getAdSignals(1);
    const meta = report.platforms.find((p) => p.platform === "META")!;
    const metaBefore = before.platforms.find((p) => p.platform === "META")!;
    expect(meta.sent - metaBefore.sent).toBe(1);
    expect(meta.failed - metaBefore.failed).toBe(1);
    expect(meta.valueSent - metaBefore.valueSent).toBe(900);
    expect(report.platforms.map((p) => p.platform)).toEqual(["META", "TIKTOK", "GOOGLE"]);
    const tiktok = report.platforms.find((p) => p.platform === "TIKTOK")!;
    const tiktokBefore = before.platforms.find((p) => p.platform === "TIKTOK")!;
    expect([tiktok.sent - tiktokBefore.sent, tiktok.test - tiktokBefore.test]).toEqual([0, 1]);

    expect(report.coverage.websiteOrders - before.coverage.websiteOrders).toBe(2);
    expect(report.coverage.metaClick - before.coverage.metaClick).toBe(1);
    expect(report.coverage.googleClick - before.coverage.googleClick).toBe(1);
    expect(report.coverage.consent - before.coverage.consent).toBe(2);

    const issue = report.recentIssues.find((i) => i.orderId === b.id && i.platform === "META");
    expect(issue).toMatchObject({ status: "FAILED", reason: "Meta 500: try again", orderNumber: b.orderNumber });
    expect(report.recentIssues.find((i) => i.orderId === b.id && i.platform === "GOOGLE")).toMatchObject({ status: "SKIPPED", reason: "nothing Google can match on" });
  });

  it("keeps chat-order Purchases apart from delivered reports", async () => {
    const before = await getAdSignals(1);
    const c = await order({});
    await prisma.adSignal.createMany({
      data: [
        { orderId: c.id, platform: "META", kind: "PURCHASE", status: "SENT", value: 1500 },
        { orderId: c.id, platform: "META", kind: "DELIVERED", status: "SKIPPED", reason: "shopper did not allow ad tracking" },
      ],
    });
    const report = await getAdSignals(1);
    const meta = report.platforms.find((p) => p.platform === "META")!;
    const metaBefore = before.platforms.find((p) => p.platform === "META")!;
    expect(meta.sent - metaBefore.sent).toBe(0);
    expect(report.chatPurchases.sent - before.chatPurchases.sent).toBe(1);
    expect(report.chatPurchases.valueSent - before.chatPurchases.valueSent).toBe(1500);
    expect(report.chatPurchases).toMatchObject({ messenger: false, whatsapp: false });
    expect(report.recentIssues.find((x) => x.orderId === c.id)).toMatchObject({ kind: "DELIVERED" });
  });
});
