import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
    expect(res.body).toEqual({ phone: "01300000000", customerName: null, orderCount: 0, lastOrder: null });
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
