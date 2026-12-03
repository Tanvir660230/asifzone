import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";

// A number's history (2026-12-03 plan, PR 3): GET /api/phone-calls/timeline merges orders, status changes,
// confirmation calls, softphone calls, problems, checkouts and chats into one newest-first list.

const tail = String(Date.now()).slice(-8);
const PHONE = `017${tail}`;
let orderId = "";
let leadId = "";

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [5] });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }], { customerPhone: PHONE, customerName: "Timeline Rahim" });
  orderId = order.id;
  const t = (min: number) => new Date(Date.now() + min * 60_000);
  await prisma.orderConfirmationAttempt.create({ data: { orderId, outcome: "NO_ANSWER", note: "rang twice", createdAt: t(1) } });
  await prisma.orderStatusHistory.create({ data: { orderId, status: "CONFIRMED", note: "confirmed on call", createdAt: t(2) } });
  await prisma.phoneCall.create({ data: { direction: "OUT", phone: PHONE, orderId, result: "ANSWERED", durationSec: 64, startedAt: t(3) } });
  const lead = await prisma.checkoutLead.create({
    data: { phone: `+88${PHONE}`, items: [], value: 1500, source: "CHECKOUT", nextCallAt: t(10), createdAt: t(4) },
  });
  leadId = lead.id;
});

afterAll(async () => {
  await prisma.phoneCall.deleteMany({ where: { phone: PHONE } });
  await prisma.checkoutLead.deleteMany({ where: { id: leadId } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("customer timeline", () => {
  it("merges every source for the number, newest first, with the order number on each", async () => {
    const res = await (await asOwner()).get(`/api/phone-calls/timeline?phone=${encodeURIComponent(PHONE)}`);
    expect(res.status).toBe(200);
    expect(res.body.phone).toBe(PHONE);
    const kinds = res.body.events.map((e: { kind: string }) => e.kind);
    expect(kinds).toEqual(["LEAD", "CALL", "STATUS", "CONFIRM", "ORDER"]);
    expect(res.body.events[1]).toMatchObject({ kind: "CALL", code: "ANSWERED", direction: "OUT", durationSec: 64, orderId });
    expect(res.body.events[2]).toMatchObject({ kind: "STATUS", code: "CONFIRMED", text: "confirmed on call" });
    expect(res.body.events[3]).toMatchObject({ kind: "CONFIRM", code: "NO_ANSWER", orderNumber: expect.any(String) });
    expect(res.body.events[0]).toMatchObject({ kind: "LEAD", amount: 1500 });
    expect(res.body.more).toBe(false);
  });

  it("cuts to the limit and says there is more", async () => {
    const res = await (await asOwner()).get(`/api/phone-calls/timeline?phone=${PHONE}&limit=2`);
    expect(res.body.events).toHaveLength(2);
    expect(res.body.more).toBe(true);
  });

  it("an unknown number has an empty history; a non-number is refused", async () => {
    const owner = await asOwner();
    const empty = await owner.get("/api/phone-calls/timeline?phone=01300000002");
    expect(empty.body).toMatchObject({ events: [], more: false });
    expect((await owner.get("/api/phone-calls/timeline?phone=abc")).status).toBe(400);
  });
});
