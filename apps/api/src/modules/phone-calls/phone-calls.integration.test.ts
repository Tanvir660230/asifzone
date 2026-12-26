import { unansweredCallMessage } from "@clothing-brand/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getProviders } from "../../providers/registry";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { RUN, asOwner, cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";

// The browser softphone's call log: started and finished by the admin who made the call, listed on the order, matched to a
// customer for incoming caller ID, and summed for the call report.

const PHONE = `017${String(Date.now()).slice(-8)}`;
let orderId = "";
let otherAdminId = "";

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [5] });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }], { customerPhone: PHONE, customerName: "Caller Test" });
  orderId = order.id;
  otherAdminId = (await prisma.adminUser.create({ data: { name: `Vitest caller ${RUN}`, email: `caller-${RUN}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
});

afterAll(async () => {
  await prisma.phoneCall.deleteMany({ where: { phone: PHONE } });
  await prisma.notification.deleteMany({ where: { type: "order.missed_call", body: { contains: PHONE } } });
  await prisma.adminUser.deleteMany({ where: { id: otherAdminId } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("phone call log", () => {
  it("starts and finishes a call, with talk time, and lists it on the order", async () => {
    const owner = await asOwner();
    const start = await owner.post("/api/phone-calls", { direction: "OUT", phone: `+88${PHONE}`, orderId });
    expect(start.status).toBe(201);
    const id = start.body.id as string;

    const row = await prisma.phoneCall.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ phone: PHONE, result: "RINGING", orderId });

    expect((await owner.post(`/api/phone-calls/${id}/answered`)).status).toBe(200);
    await prisma.phoneCall.update({ where: { id }, data: { answeredAt: new Date(Date.now() - 42_000) } });
    const done = await owner.patch(`/api/phone-calls/${id}`, { result: "ANSWERED" });
    expect(done.status).toBe(200);
    const finished = await prisma.phoneCall.findUniqueOrThrow({ where: { id } });
    expect(finished.endedAt).not.toBeNull();
    expect(finished.durationSec).toBeGreaterThanOrEqual(41);

    const list = await owner.get(`/api/phone-calls?orderId=${orderId}`);
    expect(list.status).toBe(200);
    expect(list.body.items[0]).toMatchObject({ id, result: "ANSWERED", direction: "OUT", phone: PHONE });
    expect(list.body.items[0].adminName).toBeTruthy();
  });

  it("an unanswered call has no talk time; finishing twice keeps the first result", async () => {
    const owner = await asOwner();
    const { id } = (await owner.post("/api/phone-calls", { direction: "OUT", phone: PHONE, orderId })).body;
    await owner.patch(`/api/phone-calls/${id}`, { result: "NO_ANSWER", sipCode: 480 });
    await owner.patch(`/api/phone-calls/${id}`, { result: "CANCELLED" });
    expect(await prisma.phoneCall.findUniqueOrThrow({ where: { id } })).toMatchObject({ result: "NO_ANSWER", sipCode: 480, durationSec: null });
  });

  it("refuses to finish another admin's call", async () => {
    const owner = await asOwner();
    const theirs = await prisma.phoneCall.create({ data: { direction: "OUT", phone: PHONE, adminId: otherAdminId } });
    const res = await owner.patch(`/api/phone-calls/${theirs.id}`, { result: "BUSY" });
    expect(res.status).toBe(404);
    expect((await prisma.phoneCall.findUniqueOrThrow({ where: { id: theirs.id } })).result).toBe("RINGING");
  });

  it("a call outside an order logs without one; an unknown order id is refused", async () => {
    const owner = await asOwner();
    const ok = await owner.post("/api/phone-calls", { direction: "IN", phone: PHONE });
    expect(ok.status).toBe(201);
    expect((await prisma.phoneCall.findUniqueOrThrow({ where: { id: ok.body.id } })).orderId).toBeNull();
    expect((await owner.post("/api/phone-calls", { direction: "OUT", phone: PHONE, orderId: "missing-order" })).status).toBe(404);
  });

  it("needs a signed-in admin", async () => {
    expect((await request(app).post("/api/phone-calls").send({ direction: "OUT", phone: PHONE })).status).toBe(401);
  });
});

describe("caller ID", () => {
  it("finds the customer and last order behind a number in any format", async () => {
    const owner = await asOwner();
    const res = await owner.get(`/api/phone-calls/lookup?phone=${encodeURIComponent(`+88${PHONE}`)}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ phone: PHONE, customerName: "Caller Test", orderCount: 1, lastOrder: { id: orderId, status: "PENDING" } });
  });

  it("an unknown number has no customer", async () => {
    const res = await (await asOwner()).get("/api/phone-calls/lookup?phone=01300000000");
    expect(res.body).toMatchObject({ phone: "01300000000", customerName: null, orderCount: 0, lastOrder: null });
  });
});

describe("call report", () => {
  it("sums calls, answers and talk time per staff and by hour", async () => {
    const owner = await asOwner();
    const now = new Date();
    await prisma.phoneCall.createMany({
      data: [
        { direction: "OUT", phone: PHONE, adminId: otherAdminId, result: "ANSWERED", startedAt: now, answeredAt: now, endedAt: now, durationSec: 60 },
        { direction: "OUT", phone: PHONE, adminId: otherAdminId, result: "NO_ANSWER", startedAt: now, endedAt: now },
      ],
    });
    const from = new Date(now.getTime() - 3_600_000).toISOString();
    const to = new Date(now.getTime() + 3_600_000).toISOString();
    const res = await owner.get(`/api/phone-calls/stats?from=${from}&to=${to}`);
    expect(res.status).toBe(200);
    const mine = res.body.byStaff.find((s: { adminId: string }) => s.adminId === otherAdminId);
    // The two above plus the still-ringing call from "refuses to finish another admin's call".
    expect(mine).toMatchObject({ calls: 3, answered: 1, talkSec: 60, confirmed: 0 });
    expect(res.body.byHour).toHaveLength(24);
    expect(res.body.totals.calls).toBeGreaterThanOrEqual(2);
  });

  it("shows when customers ring and how many nobody answered, and names app calls by extension", async () => {
    const owner = await asOwner();
    const at = new Date(Date.now() - 10 * 86_400_000); // a quiet day of its own
    await prisma.phoneCall.createMany({
      data: [
        { direction: "IN", phone: PHONE, result: "MISSED", startedAt: at },
        { direction: "IN", phone: PHONE, result: "MISSED", startedAt: at },
        { direction: "IN", phone: PHONE, result: "ANSWERED", startedAt: at, answeredAt: at, endedAt: at, durationSec: 30 },
        { direction: "OUT", phone: PHONE, agentExtension: "39991", result: "ANSWERED", startedAt: at, answeredAt: at, endedAt: at, durationSec: 20 },
      ],
    });
    const res = await owner.get(`/api/phone-calls/stats?from=${new Date(at.getTime() - 60_000).toISOString()}&to=${new Date(at.getTime() + 60_000).toISOString()}`);
    expect(res.body.incoming).toEqual({ calls: 3, missed: 2 });
    const hours = res.body.incomingByHour as Array<{ calls: number; missed: number }>;
    expect(hours).toHaveLength(24);
    expect(hours.reduce((n, h) => n + h.missed, 0)).toBe(2);
    expect(res.body.byStaff).toContainEqual(expect.objectContaining({ adminId: null, name: "Ext 39991", calls: 1, answered: 1 }));
    await prisma.phoneCall.deleteMany({ where: { phone: PHONE, startedAt: at } });
  });
});

describe("staff line", () => {
  it("prefers the admin's own extension when both halves are set, else the store line", async () => {
    const owner = await asOwner();
    await owner.patch("/api/settings/integrations", { values: { IPCALL_EXTENSION: "55500", IPCALL_PASSWORD: "store-pw" } });
    const token = signAccessToken({ adminId: otherAdminId, role: "STAFF" });
    const asOther = () => request(app).get("/api/settings/phone-line").set("Cookie", [`access_token=${token}`]);

    expect((await asOther()).body).toMatchObject({ extension: "55500", password: "store-pw" });

    const set = await owner.patch(`/api/auth/admins/${otherAdminId}/phone-line`, { extension: "55511", password: "own-pw" });
    expect(set.status).toBe(200);
    expect(JSON.stringify(set.body)).not.toContain("own-pw");
    expect((await prisma.adminUser.findUniqueOrThrow({ where: { id: otherAdminId } })).sipPassword).not.toBe("own-pw");
    expect((await asOther()).body).toMatchObject({ extension: "55511", password: "own-pw" });

    await owner.patch(`/api/auth/admins/${otherAdminId}/phone-line`, { extension: null, password: null });
    expect((await asOther()).body).toMatchObject({ extension: "55500" });
    await owner.patch("/api/settings/integrations", { values: { IPCALL_EXTENSION: null, IPCALL_PASSWORD: null } });
  });
});

describe("missed incoming call", () => {
  it("rings the bell once per caller (every browser logs the ring) and puts their pending order in Call now", async () => {
    const owner = await asOwner();
    await prisma.order.update({ where: { id: orderId }, data: { followUpAt: new Date(Date.now() + 86_400_000) } });
    for (let i = 0; i < 2; i++) {
      const { id } = (await owner.post("/api/phone-calls", { direction: "IN", phone: PHONE })).body;
      await owner.patch(`/api/phone-calls/${id}`, { result: "MISSED" });
    }
    const bells = await prisma.notification.findMany({ where: { type: "order.missed_call", body: { contains: PHONE } } });
    expect(bells).toHaveLength(1);
    expect(bells[0]).toMatchObject({ title: "Missed call from Caller Test", link: `/admin/orders/${orderId}` });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.followUpAt!.getTime()).toBeLessThanOrEqual(Date.now());
    expect(order.status).toBe("PENDING");
  });

  it("an answered or declined incoming call rings no bell", async () => {
    const owner = await asOwner();
    await prisma.notification.deleteMany({ where: { type: "order.missed_call", body: { contains: PHONE } } });
    const { id } = (await owner.post("/api/phone-calls", { direction: "IN", phone: PHONE })).body;
    await owner.patch(`/api/phone-calls/${id}`, { result: "DECLINED" });
    expect(await prisma.notification.count({ where: { type: "order.missed_call", body: { contains: PHONE } } })).toBe(0);
  });
});

describe("message after an unanswered call", () => {
  it("sends one SMS per order per day when the store turned it on, and none when off", async () => {
    const owner = await asOwner();
    const send = vi.spyOn(getProviders().sms, "send").mockResolvedValue(undefined as never);
    const unanswered = async (result: "NO_ANSWER" | "BUSY") => {
      const { id } = (await owner.post("/api/phone-calls", { direction: "OUT", phone: PHONE, orderId })).body;
      await owner.patch(`/api/phone-calls/${id}`, { result });
    };
    const flush = () => new Promise((r) => setTimeout(r, 300));
    try {
      await prisma.phoneCall.deleteMany({ where: { phone: PHONE } });
      await unanswered("NO_ANSWER");
      await flush();
      expect(send).not.toHaveBeenCalled(); // off by default

      await owner.patch("/api/settings/integrations", { values: { IPCALL_UNANSWERED_SMS: "on" } });
      await unanswered("BUSY");
      await unanswered("NO_ANSWER");
      await flush();
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0]![0]).toMatchObject({ to: PHONE });
      expect(send.mock.calls[0]![0].body).toContain("কল করেছিলাম");
    } finally {
      send.mockRestore();
      await owner.patch("/api/settings/integrations", { values: { IPCALL_UNANSWERED_SMS: null } });
    }
  });
});

describe("the message after an unanswered confirmation call", () => {
  it("names the order and carries the confirm link when the store has it on; the SMS stays within two parts", async () => {
    const owner = await asOwner();
    const state = async () => (await owner.get(`/api/orders/${orderId}/confirmation`)).body.unansweredMessage;
    const before = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const sms = await owner.get("/api/sms-settings");
    const was = sms.body.settings.customerSelfConfirmEnabled;
    try {
      await prisma.order.update({ where: { id: orderId }, data: { status: "PENDING", paymentMethod: "COD" } });
      await owner.patch("/api/sms-settings", { customerSelfConfirmEnabled: true });
      const on = await state();
      expect(on.hasLink).toBe(true);
      for (const text of [on.whatsapp, on.sms]) {
        expect(text).toContain(before.orderNumber);
        expect(text).toContain(`/c/${before.orderNumber}.`);
      }
      await owner.patch("/api/sms-settings", { customerSelfConfirmEnabled: false });
      const off = await state();
      expect(off.hasLink).toBe(false);
      expect(off.whatsapp).toContain(before.orderNumber);
      expect(off.sms).not.toContain("/c/");
      await prisma.order.update({ where: { id: orderId }, data: { status: "CONFIRMED" } });
      expect(await state()).toBeNull();
    } finally {
      await prisma.order.update({ where: { id: orderId }, data: { status: before.status, paymentMethod: before.paymentMethod } });
      await owner.patch("/api/sms-settings", { customerSelfConfirmEnabled: was });
    }
    const text = unansweredCallMessage({ storeName: "Nasihamart", customerName: "A", orderNumber: "NM-26-ABCDEF", confirmLink: "https://nasihamart.com/c/NM-26-ABCDEF.AbCdEfGhIj" });
    expect(text.sms.length).toBeLessThanOrEqual(134);
  });
});

describe("live strip", () => {
  it("shows who is on a call now and today's outgoing totals", async () => {
    const owner = await asOwner();
    const { id } = (await owner.post("/api/phone-calls", { direction: "OUT", phone: PHONE, orderId })).body;
    const live = await owner.get("/api/phone-calls/live");
    expect(live.status).toBe(200);
    expect(live.body.onCall.some((c: { phone: string; customerName: string }) => c.phone === PHONE && c.customerName === "Caller Test")).toBe(true);
    await owner.patch(`/api/phone-calls/${id}`, { result: "CANCELLED" });
    const after = await owner.get("/api/phone-calls/live");
    expect(after.body.onCall.some((c: { phone: string }) => c.phone === PHONE)).toBe(false);
    expect(after.body.today.calls).toBeGreaterThanOrEqual(1);
  });
});

describe("audit fixes (2026-12-02)", () => {
  const ring = async (result: "MISSED" | "ELSEWHERE" | "ANSWERED", extra: object = {}) => {
    const owner = await asOwner();
    const { id } = (await owner.post("/api/phone-calls", { direction: "IN", phone: PHONE })).body;
    return { id, res: await owner.patch(`/api/phone-calls/${id}`, { result, ...extra }) };
  };
  const bells = () => prisma.notification.count({ where: { type: "order.missed_call", body: { contains: PHONE } } });
  const clear = async () => {
    await prisma.notification.deleteMany({ where: { type: "order.missed_call", body: { contains: PHONE } } });
    await prisma.phoneCall.deleteMany({ where: { phone: PHONE } });
  };

  it("one bell when several browsers report the same missed ring at once", async () => {
    await clear();
    const owner = await asOwner();
    const ids = await Promise.all([0, 1, 2, 3].map(async () => (await owner.post("/api/phone-calls", { direction: "IN", phone: PHONE })).body.id as string));
    await Promise.all(ids.map((id) => owner.patch(`/api/phone-calls/${id}`, { result: "MISSED" })));
    expect(await bells()).toBe(1);
    expect((await prisma.notification.findFirstOrThrow({ where: { type: "order.missed_call", body: { contains: PHONE } } })).title).toBe("Missed call from Caller Test");
  });

  it("no bell for a ring a colleague answered (ELSEWHERE, or ANSWERED logged by another browser)", async () => {
    await clear();
    await ring("ELSEWHERE");
    expect(await bells()).toBe(0);
    await ring("ANSWERED");
    await ring("MISSED");
    expect(await bells()).toBe(0);
  });

  it("an incoming call lands on the caller's order", async () => {
    await clear();
    const { id } = await ring("ANSWERED", { orderId });
    expect((await prisma.phoneCall.findUniqueOrThrow({ where: { id } })).orderId).toBe(orderId);
    const list = await (await asOwner()).get(`/api/phone-calls?orderId=${orderId}`);
    expect(list.body.items.some((c: { id: string; direction: string }) => c.id === id && c.direction === "IN")).toBe(true);
  });

  it("the report and the live strip count only rings this browser dealt with", async () => {
    await clear();
    const now = new Date();
    await prisma.phoneCall.createMany({
      data: [
        { direction: "IN", phone: PHONE, adminId: otherAdminId, result: "MISSED", startedAt: now, endedAt: now },
        { direction: "IN", phone: PHONE, adminId: otherAdminId, result: "ELSEWHERE", startedAt: now, endedAt: now },
        { direction: "IN", phone: PHONE, adminId: otherAdminId, result: "ANSWERED", startedAt: now, answeredAt: now, endedAt: now, durationSec: 30 },
        { direction: "IN", phone: PHONE, adminId: otherAdminId, startedAt: now }, // still ringing
      ],
    });
    const owner = await asOwner();
    const stats = await owner.get(`/api/phone-calls/stats?from=${new Date(now.getTime() - 60_000).toISOString()}&to=${new Date(now.getTime() + 60_000).toISOString()}`);
    expect(stats.body.byStaff.find((s: { adminId: string }) => s.adminId === otherAdminId)).toMatchObject({ calls: 1, answered: 1 });
    const live = await owner.get("/api/phone-calls/live");
    expect(live.body.onCall.some((c: { phone: string }) => c.phone === PHONE)).toBe(false);
  });

  it("a call left ringing for hours closes as failed when its person starts the next one", async () => {
    await clear();
    const owner = await asOwner();
    const ownerAdmin = (await prisma.adminUser.findFirstOrThrow({ where: { role: "OWNER", isActive: true } })).id;
    const stale = await prisma.phoneCall.create({ data: { direction: "OUT", phone: PHONE, adminId: ownerAdmin, startedAt: new Date(Date.now() - 3 * 3_600_000) } });
    await owner.post("/api/phone-calls", { direction: "OUT", phone: PHONE });
    expect(await prisma.phoneCall.findUniqueOrThrow({ where: { id: stale.id } })).toMatchObject({ result: "FAILED" });
  });

  it("two unanswered calls finishing at once send one SMS", async () => {
    await clear();
    const owner = await asOwner();
    const send = vi.spyOn(getProviders().sms, "send").mockResolvedValue(undefined as never);
    try {
      await owner.patch("/api/settings/integrations", { values: { IPCALL_UNANSWERED_SMS: "on" } });
      const ids = await Promise.all([0, 1].map(async () => (await owner.post("/api/phone-calls", { direction: "OUT", phone: PHONE, orderId })).body.id as string));
      await Promise.all(ids.map((id) => owner.patch(`/api/phone-calls/${id}`, { result: "NO_ANSWER" })));
      await new Promise((r) => setTimeout(r, 400));
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      send.mockRestore();
      await owner.patch("/api/settings/integrations", { values: { IPCALL_UNANSWERED_SMS: null } });
    }
  });
});
