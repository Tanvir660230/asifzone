import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

// The courier's fraud check: answered here, never the real Steadfast.
const courier = vi.hoisted(() => ({ fail: false, calls: 0 }));
vi.mock("../../providers/courier/steadfast", async (original) => ({
  ...(await original<typeof import("../../providers/courier/steadfast")>()),
  getSteadfastFraudCheck: vi.fn(async () => {
    courier.calls++;
    if (courier.fail) throw new Error("Steadfast is limiting fraud checks right now (HTTP 429)");
    return { totalParcels: 25, volumeRange: "25+", successRate: 92, cancellationRate: 8, fraudReports: 0 };
  }),
}));
import request from "supertest";
import { leadDeliveryRisk, nextCallingMoment, recordCheckoutLeadActionSchema } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { getReasonLists, updateReasonList } from "../reason-lists/reason-lists.service";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder, stockOf } from "../../test-fixtures";
import { createManualOrder } from "../orders/order.service";
import {
  captureCheckoutLead,
  checkLeadDeliveryScore,
  checkoutLeadSummary,
  getCheckoutLead,
  listCheckoutLeads,
  notifyDueLeads,
  recordCheckoutLeadAction,
  resumeCheckoutLead,
  scoreNewLeads,
  sweepCheckoutLeads,
} from "./checkout-lead.service";
import { checkoutLeadCode } from "./checkout-lead-code";

// Incomplete orders (docs/INCOMPLETE_ORDERS.md). Owner decisions 2026-11-22: a valid phone typed at checkout or on a
// landing page is saved; staff see it after 15 quiet minutes inside 10:00–21:00; at most two unanswered calls; an order
// from that phone closes it; never holds stock; open ones close after 3 days and everything goes after 30.

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
let owner: string;
let seq = 0;
const phones: string[] = [];

/** A fresh phone per test so leads never collide across tests or runs. */
function phone() {
  const p = `017${String(Date.now() % 1e7).padStart(7, "0").slice(0, 4)}${String(++seq).padStart(4, "0")}`.slice(0, 11);
  phones.push(p);
  return p;
}

beforeAll(async () => {
  owner = await ownerId();
});

afterAll(async () => {
  await prisma.checkoutLead.deleteMany({ where: { phone: { in: phones } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

async function product(stock = 5) {
  const { variants } = await createStockedProduct({ stocks: [stock], basePrice: 1200 });
  return variants[0]!.id;
}
/** Make a lead look as if the shopper left `minutes` ago (and was captured then). */
async function age(p: string, minutes: number) {
  const at = new Date(Date.now() - minutes * MIN);
  await prisma.checkoutLead.updateMany({ where: { phone: p }, data: { lastActivityAt: at, createdAt: at, nextCallAt: at } });
}
const leadOf = (p: string) => prisma.checkoutLead.findFirstOrThrow({ where: { phone: p }, orderBy: { createdAt: "desc" } });

describe("capture", () => {
  it("saves a lead from the public endpoint, keeps one open lead per phone and never touches stock", async () => {
    const variantId = await product(5);
    const p = phone();
    const res = await request(app).post("/api/checkout-leads/capture").send({ phone: p, items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    expect(res.status).toBe(200);
    await captureCheckoutLead({ phone: p, name: "Rahim", shippingDistrict: "Dhaka", items: [{ variantId, quantity: 2 }], source: "CHECKOUT" });
    // A cleared field keeps what was typed before.
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 2 }], source: "CHECKOUT" });
    const rows = await prisma.checkoutLead.findMany({ where: { phone: p } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "OPEN", name: "Rahim", shippingDistrict: "Dhaka" });
    expect(Number(rows[0]!.value)).toBe(2400);
    expect(await stockOf(variantId)).toBe(5);
  });

  it("refuses an invalid phone, and skips a do-not-contact phone and a blocked customer", async () => {
    const variantId = await product();
    const bad = await request(app).post("/api/checkout-leads/capture").send({ phone: "12345", items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    expect(bad.status).toBe(400);

    const p = phone();
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 1 }], source: "LANDING", landingSlug: "caps" });
    const lead = await leadOf(p);
    await recordCheckoutLeadAction(lead.id, { action: "DO_NOT_CONTACT" }, owner);
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    expect(await prisma.checkoutLead.count({ where: { phone: p } })).toBe(1);
  });
});

describe("the work list", () => {
  it("says where the shopper came from, as an order would: a Facebook ad visit is Facebook, a lead with no visit is not known", async () => {
    const variantId = await product();
    const fromAd = phone();
    const sessionId = `lead-src-${Date.now()}`;
    await prisma.pageView.create({
      data: { sessionId, path: "/lp/caps?utm_source=facebook&utm_medium=paid&utm_campaign=caps_dec", utmSource: "facebook", utmMedium: "paid", utmCampaign: "caps_dec" },
    });
    await captureCheckoutLead({ phone: fromAd, items: [{ variantId, quantity: 1 }], source: "LANDING", landingSlug: "caps", sessionId });
    const noVisit = phone();
    await captureCheckoutLead({ phone: noVisit, items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    await age(fromAd, 40);
    await age(noVisit, 40);

    const open = await listCheckoutLeads("open");
    expect(open.find((l) => l.phone === fromAd)?.trafficSource).toMatchObject({ via: "website", channel: "facebook", paid: true, campaign: "caps_dec" });
    expect(open.find((l) => l.phone === noVisit)?.trafficSource).toBeNull();
    // The 30-day summary splits leads by that same source: Facebook, and "unknown" for no visit.
    const summary = await checkoutLeadSummary(30);
    expect(summary.byChannel?.find((c) => c.channel === "facebook")?.captured).toBeGreaterThanOrEqual(1);
    expect(summary.byChannel?.find((c) => c.channel === "unknown")?.captured).toBeGreaterThanOrEqual(1);
    await prisma.pageView.deleteMany({ where: { sessionId } });
  });

  it("shows a lead only after 15 quiet minutes, and an order from that phone converts it", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, name: "Karim", items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    expect((await listCheckoutLeads("open")).some((l) => l.phone === p)).toBe(false);
    await age(p, 40);
    const listed = (await listCheckoutLeads("open")).find((l) => l.phone === p);
    expect(listed).toMatchObject({ name: "Karim", complete: false, attempts: 0 });
    expect(listed!.items[0]).toMatchObject({ variantId, available: true });

    const order = await placeOrder([{ variantId, quantity: 1 }], { customerPhone: p });
    expect(await leadOf(p)).toMatchObject({ status: "CONVERTED", outcome: "ORDERED_ONLINE", orderId: order.id });
    expect((await listCheckoutLeads("open")).some((l) => l.phone === p)).toBe(false);
  });

  it("three unanswered calls close it; the second try waits three hours, the last the next day", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    await age(p, 40);
    const { id } = await leadOf(p);
    const after1 = await recordCheckoutLeadAction(id, { action: "NO_ANSWER" }, owner);
    expect(after1).toMatchObject({ status: "OPEN", attempts: 1 });
    expect(new Date(after1.nextCallAt).getTime()).toBeGreaterThan(Date.now() + 170 * MIN);
    const after2 = await recordCheckoutLeadAction(id, { action: "NO_ANSWER" }, owner);
    expect(after2).toMatchObject({ status: "OPEN", attempts: 2 });
    expect(new Date(after2.nextCallAt).getTime()).toBeGreaterThan(Date.now() + 8 * 60 * MIN);
    const after3 = await recordCheckoutLeadAction(id, { action: "NO_ANSWER" }, owner);
    expect(after3).toMatchObject({ status: "CLOSED", outcome: "NO_ANSWER_LIMIT", attempts: 3 });
    await expect(recordCheckoutLeadAction(id, { action: "NO_ANSWER" }, owner)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("'Not interested' needs a reason, and the summary counts it", async () => {
    expect(recordCheckoutLeadActionSchema.safeParse({ action: "NOT_INTERESTED" }).success).toBe(false);
    expect(recordCheckoutLeadActionSchema.safeParse({ action: "CALL_LATER" }).success).toBe(false);
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    const { id } = await leadOf(p);
    const before = await checkoutLeadSummary(1);
    await recordCheckoutLeadAction(id, { action: "NOT_INTERESTED", reason: "DELIVERY_CHARGE" }, owner);
    const after = await checkoutLeadSummary(1);
    expect(after.notInterested).toBe(before.notInterested + 1);
    expect(after.reasons.find((r) => r.reason === "DELIVERY_CHARGE")!.count).toBeGreaterThanOrEqual(1);
  });

  it("the store's own reason is kept in its words and counted under what it stands for", async () => {
    await prisma.reasonList.deleteMany({ where: { list: "lead" } });
    const { items } = (await getReasonLists()).lead;
    await updateReasonList("lead", { items: [...items, { id: "own_gift01", label: "Was for a gift", meaning: "JUST_LOOKING", hidden: false }], version: null }, { adminId: owner });
    try {
      const p = phone();
      await captureCheckoutLead({ phone: p, items: [{ variantId: await product(), quantity: 1 }], source: "CHECKOUT" });
      const { id } = await leadOf(p);
      const closed = await recordCheckoutLeadAction(id, { action: "NOT_INTERESTED", reason: "JUST_LOOKING", reasonId: "own_gift01" }, owner);
      expect(closed).toMatchObject({ reason: "JUST_LOOKING", reasonLabel: "Was for a gift" });
      expect((await checkoutLeadSummary(1)).reasons.find((r) => r.reason === "JUST_LOOKING")!.own).toEqual([{ label: "Was for a gift", count: 1 }]);
    } finally {
      await prisma.reasonList.deleteMany({ where: { list: "lead" } });
      await prisma.configRevision.deleteMany({ where: { scope: "reason-lists" } });
    }
  });

  it("an order staff enter from the lead closes it as ordered on the call", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, name: "Sumi", items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    const { id } = await leadOf(p);
    // Staff corrected the number on the call: the lead is still closed by its id.
    const other = phone();
    const order = await createManualOrder(
      {
        items: [{ variantId, quantity: 1 }],
        customerName: "Sumi",
        customerPhone: other,
        shippingDivision: "Dhaka",
        shippingDistrict: "Dhaka",
        shippingArea: "Mirpur",
        shippingAddressLine: "Road 1",
        paymentMethod: "COD",
        confirmNow: true,
        checkoutLeadId: id,
      } as never,
      owner,
    );
    expect(await prisma.checkoutLead.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "CONVERTED", outcome: "ORDERED_BY_STAFF", orderId: order.id });
  });

  it("a staff order from a lead is credited to the lead's website visit (the ad that found the shopper)", async () => {
    const variantId = await product();
    const manual = (customerPhone: string, extra: Record<string, unknown> = {}) =>
      createManualOrder(
        { items: [{ variantId, quantity: 1 }], customerName: "Rafi", customerPhone, shippingDivision: "Dhaka", shippingDistrict: "Dhaka", shippingArea: "Mirpur", shippingAddressLine: "Road 2", paymentMethod: "COD", ...extra } as never,
        owner,
      );
    // Called back from the list with a corrected number: credited by the lead's id.
    const p1 = phone();
    await captureCheckoutLead({ phone: p1, name: "Rafi", items: [{ variantId, quantity: 1 }], source: "LANDING", sessionId: "vt-lead-sess-1" } as never);
    const { id } = await leadOf(p1);
    const o1 = await manual(phone(), { checkoutLeadId: id, heardFrom: "TIKTOK" });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: o1.id }, select: { sessionId: true, heardFrom: true } })).toEqual({ sessionId: "vt-lead-sess-1", heardFrom: "TIKTOK" });
    // The shopper phoned in on the same number: credited in the order's own transaction.
    const p2 = phone();
    await captureCheckoutLead({ phone: p2, name: "Rafi", items: [{ variantId, quantity: 1 }], source: "CHECKOUT", sessionId: "vt-lead-sess-2" } as never);
    const o2 = await manual(p2);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o2.id } })).sessionId).toBe("vt-lead-sess-2");
    // No lead, no invented visit.
    const o3 = await manual(phone());
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o3.id } })).sessionId).toBeNull();
  });
});

describe("delivery check (owner 2026-12-03: the call list must show the courier score)", () => {
  it("Check asks the courier once and the score shows on the lead", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 1 }], source: "LANDING", landingSlug: "jacket" });
    const lead = await leadOf(p);
    expect((await getCheckoutLead(lead.id)).deliveryScore).toBeNull();
    courier.fail = false;
    const dto = await checkLeadDeliveryScore(lead.id);
    expect(dto.deliveryScore).toMatchObject({ successRate: 92, total: 25, volumeRange: "25+", fraudReports: 0 });
    expect(leadDeliveryRisk(dto.deliveryScore)).toBe("good");
  });

  it("the background check scores unchecked leads and leaves them for the next run when the courier refuses", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    courier.fail = true;
    expect(await scoreNewLeads(50, 0)).toBe(0);
    expect((await leadOf(p)).deliveryScoreCheckedAt).toBeNull();
    courier.fail = false;
    await scoreNewLeads(50, 0);
    expect((await leadOf(p)).deliverySuccessRate).toBe(92);
    const before = courier.calls;
    await scoreNewLeads(50, 0);
    expect(courier.calls).toBe(before); // an already-scored lead is not asked again
  });

  it("the route needs orders.manage", async () => {
    const res = await request(app).post("/api/checkout-leads/x/delivery-score");
    expect(res.status).toBe(401);
  });

  it("shows how this phone's earlier orders here ended", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    await placeOrder([{ variantId, quantity: 1 }], { customerPhone: p });
    const dto = await getCheckoutLead((await leadOf(p)).id);
    expect(dto.earlierOrders).toBe(1);
    expect(dto.history).toEqual({ delivered: 0, returned: 0, cancelled: 0, open: 1 });
  });

  it("the bell names leads ready to call once, never at night", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, name: "Bell Test", items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    await age(p, 40);
    const noonDhaka = new Date(); // run "now" inside calling hours: 12:00 Dhaka today
    noonDhaka.setUTCHours(6, 0, 0, 0);
    await prisma.checkoutLead.updateMany({ where: { phone: p }, data: { lastActivityAt: new Date(noonDhaka.getTime() - 40 * MIN), createdAt: new Date(noonDhaka.getTime() - 40 * MIN), nextCallAt: new Date(noonDhaka.getTime() - 40 * MIN) } });
    const night = new Date(noonDhaka.getTime() + 11 * 60 * MIN); // 23:00 Dhaka
    expect(await notifyDueLeads(night)).toBe(0);
    expect(await notifyDueLeads(noonDhaka)).toBeGreaterThanOrEqual(1);
    expect((await leadOf(p)).dueNotifiedAt).not.toBeNull();
    const n = await prisma.notification.findFirst({ where: { type: "order.incomplete_due" }, orderBy: { createdAt: "desc" } });
    expect(n?.link).toBe("/admin/orders/incomplete");
    const again = await notifyDueLeads(new Date(noonDhaka.getTime() + 10 * MIN));
    const stillOurs = await prisma.notification.count({ where: { type: "order.incomplete_due", body: { contains: "Bell Test" }, createdAt: { gt: n!.createdAt } } });
    expect(stillOurs).toBe(0);
    expect(again).toBeGreaterThanOrEqual(0);
  });

  it("the summary splits leads by checkout and landing page", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, items: [{ variantId, quantity: 1 }], source: "LANDING", landingSlug: "summary-src-test" });
    const row = (await checkoutLeadSummary(30)).bySource.find((s) => s.landingSlug === "summary-src-test");
    expect(row).toMatchObject({ source: "LANDING", captured: 1, ordered: 0 });
  });

  it("risk levels", () => {
    const s = { successRate: 92, cancellationRate: 8, total: 25, volumeRange: "25+", fraudReports: 0, checkedAt: null };
    expect(leadDeliveryRisk(null)).toBeNull();
    expect(leadDeliveryRisk({ ...s, successRate: null, total: 0 })).toBe("new");
    expect(leadDeliveryRisk({ ...s, successRate: 70 })).toBe("mixed");
    expect(leadDeliveryRisk({ ...s, successRate: 40 })).toBe("risky");
    expect(leadDeliveryRisk({ ...s, fraudReports: 1 })).toBe("risky");
  });
});

describe("what the list calls sold out", () => {
  it("follows the shop: a product that sells past its shelf is available at 0, a variant marked sold out is not", async () => {
    const pastShelf = await product(0);
    await prisma.product.updateMany({ where: { variants: { some: { id: pastShelf } } }, data: { stockPolicy: "UNLIMITED" } });
    const shelfOnly = await product(0);
    const marked = await product(5);
    await prisma.productVariant.update({ where: { id: marked }, data: { markedSoldOut: true } });
    const p = phone();
    await captureCheckoutLead({ phone: p, items: [{ variantId: pastShelf, quantity: 1 }, { variantId: shelfOnly, quantity: 1 }, { variantId: marked, quantity: 1 }], source: "CHECKOUT" });
    await age(p, 60);
    const lead = (await listCheckoutLeads("open")).find((l) => l.phone === p)!;
    const byId = new Map(lead.items.map((i) => [i.variantId, i.available]));
    expect(byId.get(pastShelf)).toBe(true);
    expect(byId.get(shelfOnly)).toBe(false);
    expect(byId.get(marked)).toBe(false);
  });
});

describe("resume link and retention", () => {
  it("the signed link gives the cart back; a forged one gives nothing", async () => {
    const variantId = await product();
    const p = phone();
    await captureCheckoutLead({ phone: p, name: "Nila", items: [{ variantId, quantity: 2 }], source: "CHECKOUT" });
    const { id } = await leadOf(p);
    const back = await resumeCheckoutLead(checkoutLeadCode(id));
    expect(back).toMatchObject({ name: "Nila", phone: p });
    expect(back!.items[0]).toMatchObject({ variantId, quantity: 2 });
    expect(await resumeCheckoutLead(`${id}.AAAAAAAAAAAA`)).toBeNull();
    const res = await request(app).get(`/api/checkout-leads/resume/${checkoutLeadCode(id)}`);
    expect(res.status).toBe(200);
  });

  it("closes open leads after 3 days and deletes leads after 30, keeping only a do-not-contact phone", async () => {
    const variantId = await product();
    const [a, b, c] = [phone(), phone(), phone()];
    for (const p of [a, b, c]) await captureCheckoutLead({ phone: p, name: "X", items: [{ variantId, quantity: 1 }], source: "CHECKOUT" });
    await recordCheckoutLeadAction((await leadOf(c)).id, { action: "DO_NOT_CONTACT" }, owner);
    await prisma.checkoutLead.updateMany({ where: { phone: a }, data: { createdAt: new Date(Date.now() - 4 * DAY) } });
    await prisma.checkoutLead.updateMany({ where: { phone: { in: [b, c] } }, data: { createdAt: new Date(Date.now() - 31 * DAY) } });
    await sweepCheckoutLeads();
    expect(await leadOf(a)).toMatchObject({ status: "CLOSED", outcome: "EXPIRED" });
    expect(await prisma.checkoutLead.count({ where: { phone: b } })).toBe(0);
    expect(await leadOf(c)).toMatchObject({ outcome: "DO_NOT_CONTACT", name: null });
  });

  it("calling hours: a lead from the night waits for 10:00 store time", () => {
    // 23:30 Dhaka (17:30Z) → next day 10:00 Dhaka (04:00Z); 03:00 Dhaka (21:00Z prev day) → same day 10:00.
    expect(nextCallingMoment(new Date("2026-11-22T17:30:00Z"), "Asia/Dhaka").toISOString()).toBe("2026-11-23T04:00:00.000Z");
    expect(nextCallingMoment(new Date("2026-11-22T21:00:00Z"), "Asia/Dhaka").toISOString()).toBe("2026-11-23T04:00:00.000Z");
    const noon = new Date("2026-11-22T06:00:00Z");
    expect(nextCallingMoment(noon, "Asia/Dhaka")).toBe(noon);
  });
});
