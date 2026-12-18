import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { RUN, asOwner, cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { CALLBACK_CLAIM_MS, missedCallsToReturn } from "./call-followups.service";

// The Calls page (2026-12-09 plan, PR 1): every call in one list with filters and search, and a call-back list that
// keeps a number until someone calls it back (or dismisses it), with "I'm taking this" so two people don't call the
// same customer.

const tail = String(Date.now()).slice(-7);
const ORDERED = `0171${tail}`; // has an order; called out twice, rang in once (ring logged by two browsers)
const STRANGER = `0181${tail}`; // no order; rang 10 days ago, never called back
const ANCIENT = `0182${tail}`; // rang 40 days ago
const CLAIMED = `0183${tail}`; // rang; used for claim / dismiss
const PHONES = [ORDERED, STRANGER, ANCIENT, CLAIMED];
const CSRF = "vitest-csrf";
let otherAdminId = "";
let orderId = "";
let orderNumber = "";
const NAME = `Callcenter ${RUN}`;

const ago = (min: number) => new Date(Date.now() - min * 60_000);
const missed = (phone: string, min: number, adminId?: string) => ({ direction: "IN", phone, result: "MISSED", startedAt: ago(min), endedAt: ago(min), adminId: adminId ?? null });

function asOther() {
  const cookie = [`access_token=${signAccessToken({ adminId: otherAdminId, role: "STAFF" })}`, `csrf_token=${CSRF}`];
  const auth = (r: request.Test) => r.set("Cookie", cookie).set("X-CSRF-Token", CSRF);
  return {
    get: (url: string) => auth(request(app).get(url)),
    post: (url: string) => auth(request(app).post(url)).send({}),
    delete: (url: string) => auth(request(app).delete(url)),
  };
}

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [5] });
  const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }], { customerPhone: ORDERED, customerName: NAME });
  orderId = order.id;
  orderNumber = (await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).orderNumber;
  otherAdminId = (await prisma.adminUser.create({ data: { name: `Vitest callcenter ${RUN}`, email: `callcenter-${RUN}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
  const me = await ownerId();
  await prisma.phoneCall.createMany({
    data: [
      { direction: "OUT", phone: ORDERED, orderId, adminId: me, result: "ANSWERED", startedAt: ago(90), answeredAt: ago(90), endedAt: ago(87), durationSec: 180, note: "Wants size L" },
      { direction: "OUT", phone: ORDERED, orderId, adminId: otherAdminId, result: "NO_ANSWER", startedAt: ago(80), endedAt: ago(79) },
      // One incoming ring, answered in my browser; the other browser on the line logs it as answered elsewhere.
      { direction: "IN", phone: ORDERED, adminId: me, result: "ANSWERED", startedAt: ago(70), answeredAt: ago(70), endedAt: ago(68), durationSec: 120 },
      { direction: "IN", phone: ORDERED, adminId: otherAdminId, result: "ELSEWHERE", startedAt: ago(70), endedAt: ago(70) },
      // One ring nobody answered, logged by both browsers.
      missed(STRANGER, 10 * 24 * 60, me), missed(STRANGER, 10 * 24 * 60, otherAdminId),
      missed(ANCIENT, 40 * 24 * 60),
      missed(CLAIMED, 30),
    ],
  });
});

afterAll(async () => {
  await prisma.phoneCall.deleteMany({ where: { phone: { in: PHONES } } });
  await prisma.adminUser.deleteMany({ where: { id: otherAdminId } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

type LogItem = { id: string; phone: string; direction: string; result: string; adminId: string | null; adminName: string | null; orderNumber: string | null; customerName: string | null; note: string | null };
const mine = (items: LogItem[]) => items.filter((i) => PHONES.includes(i.phone));

describe("call log", () => {
  it("lists every call newest first, with the order and customer, hiding rings another browser answered", async () => {
    const res = await (await asOwner()).get(`/api/phone-calls/log?q=${ORDERED}`);
    expect(res.status).toBe(200);
    const items = mine(res.body.items);
    expect(items.map((i) => [i.direction, i.result])).toEqual([
      ["IN", "ANSWERED"],
      ["OUT", "NO_ANSWER"],
      ["OUT", "ANSWERED"],
    ]);
    // The incoming call matched no order on the row, but the number's customer is still named.
    expect(items[0]).toMatchObject({ customerName: NAME, orderNumber: null });
    expect(items[2]).toMatchObject({ customerName: NAME, orderNumber, note: "Wants size L" });
  });

  it("shows one ring once, however many browsers logged it", async () => {
    const res = await (await asOwner()).get(`/api/phone-calls/log?q=${STRANGER}`);
    const items = mine(res.body.items);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ result: "MISSED", adminName: null, customerName: null });
  });

  it("filters by direction, result and person", async () => {
    const owner = await asOwner();
    const out = mine((await owner.get(`/api/phone-calls/log?q=${ORDERED}&direction=OUT`)).body.items);
    expect(out.every((i) => i.direction === "OUT")).toBe(true);
    expect(out).toHaveLength(2);
    const unanswered = mine((await owner.get(`/api/phone-calls/log?q=${ORDERED}&result=NO_ANSWER`)).body.items);
    expect(unanswered.map((i) => i.result)).toEqual(["NO_ANSWER"]);
    const theirs = mine((await asOther().get(`/api/phone-calls/log?q=${ORDERED}&admin=me`)).body.items);
    expect(theirs.map((i) => i.adminId)).toEqual([otherAdminId]);
  });

  it("finds calls by customer name and order number", async () => {
    const owner = await asOwner();
    const byName = mine((await owner.get(`/api/phone-calls/log?q=${encodeURIComponent(NAME.toLowerCase())}`)).body.items);
    expect(byName.length).toBe(3);
    const byOrder = mine((await owner.get(`/api/phone-calls/log?q=${encodeURIComponent(orderNumber)}`)).body.items);
    expect(byOrder.length).toBe(3);
    // Part of the number typed with the country code still finds it.
    const byIntl = mine((await owner.get(`/api/phone-calls/log?q=${encodeURIComponent(`+880 171${tail.slice(0, 4)}`)}`)).body.items);
    expect(byIntl.some((i) => i.phone === ORDERED)).toBe(true);
  });

  it("pages with a cursor", async () => {
    const owner = await asOwner();
    const first = await owner.get(`/api/phone-calls/log?q=${ORDERED}&limit=2`);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await owner.get(`/api/phone-calls/log?q=${ORDERED}&limit=2&cursor=${first.body.nextCursor}`);
    expect(mine(second.body.items).map((i) => i.result)).toEqual(["ANSWERED"]);
    expect(second.body.nextCursor).toBeNull();
  });

  it("rejects a bad filter", async () => {
    expect((await (await asOwner()).get("/api/phone-calls/log?direction=SIDEWAYS")).status).toBe(400);
  });
});

describe("call-back list", () => {
  it("keeps a number for 30 days until someone calls back, oldest wait known", async () => {
    const list = (await missedCallsToReturn()).filter((m) => PHONES.includes(m.phone));
    expect(list.map((m) => m.phone).sort()).toEqual([CLAIMED, STRANGER].sort());
    const stranger = list.find((m) => m.phone === STRANGER)!;
    expect(stranger.rings).toBe(1);
    expect(new Date(stranger.firstRangAt).getTime()).toBeLessThan(Date.now() - 9 * 86_400_000);
  });

  it("one person takes a number; others see who and cannot take it", async () => {
    const owner = await asOwner();
    const take = await owner.post(`/api/phone-calls/missed/${CLAIMED}/claim`);
    expect(take.status).toBe(200);
    const entry = (await asOther().get("/api/phone-calls/missed")).body.items.find((m: { phone: string }) => m.phone === CLAIMED);
    expect(entry.claimedBy).toMatchObject({ adminId: await ownerId() });
    expect((await asOther().post(`/api/phone-calls/missed/${CLAIMED}/claim`)).status).toBe(409);
    // Taking it again yourself is fine.
    expect((await owner.post(`/api/phone-calls/missed/${CLAIMED}/claim`)).status).toBe(200);
  });

  it("a take lapses after its time, and can be let go", async () => {
    await prisma.phoneCall.updateMany({ where: { phone: CLAIMED }, data: { callbackClaimedAt: new Date(Date.now() - CALLBACK_CLAIM_MS - 1000) } });
    expect((await asOther().post(`/api/phone-calls/missed/${CLAIMED}/claim`)).status).toBe(200);
    expect((await asOther().delete(`/api/phone-calls/missed/${CLAIMED}/claim`)).status).toBe(200);
    const entry = (await missedCallsToReturn()).find((m) => m.phone === CLAIMED)!;
    expect(entry.claimedBy).toBeNull();
  });

  it("dismissing takes a number off until it rings again", async () => {
    const owner = await asOwner();
    expect((await owner.post(`/api/phone-calls/missed/${CLAIMED}/dismiss`)).status).toBe(200);
    expect((await missedCallsToReturn()).some((m) => m.phone === CLAIMED)).toBe(false);
    await prisma.phoneCall.create({ data: missed(CLAIMED, 1) });
    const back = (await missedCallsToReturn()).find((m) => m.phone === CLAIMED);
    expect(back).toMatchObject({ rings: 1, claimedBy: null });
  });

  it("refuses a number with nothing to call back", async () => {
    expect((await (await asOwner()).post(`/api/phone-calls/missed/${ORDERED}/claim`)).status).toBe(404);
  });
});

describe("call-back report", () => {
  it("is the owner's: a report with this period's numbers; staff are refused; a bad period is rejected", async () => {
    const owner = await asOwner();
    const res = await owner.get("/api/phone-calls/callback-report?days=14");
    expect(res.status).toBe(200);
    // STRANGER rang 10 days ago and was never called back.
    expect(res.body).toMatchObject({ days: 14 });
    expect(res.body.missed).toBeGreaterThanOrEqual(1);
    expect(res.body.waiting).toBeGreaterThanOrEqual(1);
    expect((await asOther().get("/api/phone-calls/callback-report")).status).toBe(403);
    expect((await owner.get("/api/phone-calls/callback-report?days=500")).status).toBe(400);
  });
});
