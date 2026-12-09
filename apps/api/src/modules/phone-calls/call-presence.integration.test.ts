import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../config/prisma";
import { RUN, asOwner, cleanupFixtures, ownerId } from "../../test-fixtures";
import { onLineRing, onLineRingEnd, ringRecipients } from "./ring-alerts.service";
import { recordServerRing } from "./phone-calls.service";

// Taking calls (2026-12-09): calls on/off, browser presence, call notifications for phones with the admin closed, and
// rings the server heard that no browser logged.

const sent = vi.hoisted(() => [] as Array<{ endpoint: string; title: string; data?: Record<string, unknown> }>);
vi.mock("../../providers/push/web-push", async (orig) => ({
  ...(await orig<typeof import("../../providers/push/web-push")>()),
  sendPush: vi.fn(async (input: { subscription: { endpoint: string }; title: string; data?: Record<string, unknown> }) => {
    sent.push({ endpoint: input.subscription.endpoint, title: input.title, data: input.data });
  }),
}));
vi.mock("../settings/integrations.service", async (orig) => ({
  ...(await orig<typeof import("../settings/integrations.service")>()),
  // Never rewrites the test database's push keys.
  generateWebPushKeys: vi.fn(async () => []),
}));


const tail = String(Date.now()).slice(-7);
const UNHEARD = `0191${tail}`;
const HEARD = `0192${tail}`;
const ELSEWHERE = `0193${tail}`;
const RUNG = `0194${tail}`;
const PHONES = [UNHEARD, HEARD, ELSEWHERE, RUNG];
const ENDPOINT = `https://push.example.test/${RUN}`;
let me = "";

beforeAll(async () => {
  me = await ownerId();
});

beforeEach(async () => {
  sent.length = 0;
  await prisma.phoneCallPresence.deleteMany({ where: { adminId: me } });
});

afterAll(async () => {
  await prisma.phoneCall.deleteMany({ where: { phone: { in: PHONES } } });
  await prisma.notification.deleteMany({ where: { type: "order.missed_call", body: { contains: tail } } });
  await prisma.adminPushSubscription.deleteMany({ where: { endpoint: ENDPOINT } });
  await prisma.phoneCallPresence.deleteMany({ where: { adminId: me } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("taking calls", () => {
  it("is on by default; turning it off shows for me and the team", async () => {
    const owner = await asOwner();
    expect((await owner.get("/api/phone-calls/presence")).body.me).toEqual({ available: true });
    expect((await owner.put("/api/phone-calls/presence", { available: false })).status).toBe(200);
    const view = (await owner.get("/api/phone-calls/presence")).body;
    expect(view.me.available).toBe(false);
    expect(view.team.find((t: { adminId: string }) => t.adminId === me)).toMatchObject({ available: false, online: false });
    // The watch on the line is off under tests (providers off).
    expect(view.line.state).toBe("off");
  });

  it("shows a browser with the line as online from its heartbeat", async () => {
    const owner = await asOwner();
    await owner.post("/api/phone-calls/presence/heartbeat", { registered: true, onScreen: false });
    const view = (await owner.get("/api/phone-calls/presence")).body;
    expect(view.team.find((t: { adminId: string }) => t.adminId === me)).toMatchObject({ online: true, available: true });
  });

  it("rejects a malformed subscription", async () => {
    const res = await (await asOwner()).post("/api/phone-calls/push-subscriptions", { endpoint: "not a url", keys: {} });
    expect(res.status).toBe(400);
  });
});

describe("call notifications", () => {
  it("rings a subscribed admin with calls on, not one who has calls off or is looking at the admin", async () => {
    const owner = await asOwner();
    expect((await owner.post("/api/phone-calls/push-subscriptions", { endpoint: ENDPOINT, keys: { p256dh: "p", auth: "a" } })).status).toBe(201);
    expect(await ringRecipients()).toContain(me);

    await owner.put("/api/phone-calls/presence", { available: false });
    expect(await ringRecipients()).not.toContain(me);

    await owner.put("/api/phone-calls/presence", { available: true });
    await owner.post("/api/phone-calls/presence/heartbeat", { registered: true, onScreen: true });
    expect(await ringRecipients()).not.toContain(me);

    // The phone is locked (the page hides): its notification comes back at once, not 90 s later.
    await owner.post("/api/phone-calls/presence/heartbeat", { registered: true, onScreen: false });
    expect(await ringRecipients()).toContain(me);
    // The page leaves the line: the same.
    await owner.post("/api/phone-calls/presence/heartbeat", { registered: true, onScreen: true });
    await owner.post("/api/phone-calls/presence/heartbeat", { registered: false, onScreen: false });
    expect(await ringRecipients()).toContain(me);
  });

  it("lets a declined ring go (nothing to release with the watch off under tests)", async () => {
    const res = await (await asOwner()).post("/api/phone-calls/rings/release", { callId: "abc@host" });
    expect(res.status).toBe(200);
    expect(res.body.released).toBe(false);
  });

  it("sends a test notification to my devices", async () => {
    const res = await (await asOwner()).post("/api/phone-calls/push-subscriptions/test");
    expect(res.status).toBe(200);
    expect(res.body.devices).toBeGreaterThanOrEqual(1);
    expect(sent.some((s) => s.endpoint === ENDPOINT && s.data?.kind === "call-test")).toBe(true);
  });

  it("rings, then turns the notification into a missed call, and logs the ring nobody heard", async () => {
    const ring = { id: `ring-${RUN}-a`, from: `88${RUNG}`, name: "", startedAt: new Date() };
    await onLineRing(ring);
    const ringing = sent.filter((s) => s.endpoint === ENDPOINT);
    expect(ringing.map((s) => s.data?.kind)).toEqual(["call-ringing"]);
    expect(ringing[0]!.title).toContain(RUNG);

    await onLineRingEnd(ring, "hung-up");
    expect(sent.filter((s) => s.endpoint === ENDPOINT).map((s) => [s.data?.kind, s.data?.tag])).toEqual([
      ["call-ringing", ringing[0]!.data?.tag],
      ["call-missed", ringing[0]!.data?.tag],
    ]);
    const rows = await prisma.phoneCall.findMany({ where: { phone: RUNG } });
    expect(rows.map((r) => [r.direction, r.result, r.adminId])).toEqual([["IN", "MISSED", null]]);
  }, 20_000);

  it("can be turned off from this device", async () => {
    const owner = await asOwner();
    await owner.post("/api/phone-calls/push-subscriptions/remove", { endpoint: ENDPOINT });
    expect(await prisma.adminPushSubscription.count({ where: { endpoint: ENDPOINT } })).toBe(0);
    expect(await ringRecipients()).not.toContain(me);
  });
});

describe("rings the server heard", () => {
  it("logs a ring no browser heard as missed, with a bell entry", async () => {
    const startedAt = new Date(Date.now() - 30_000);
    const out = await recordServerRing({ from: `+88${UNHEARD}`, startedAt, endedAt: new Date(), answeredElsewhere: false });
    expect(out).toEqual({ phone: UNHEARD, heardInBrowser: false, answered: false });
    expect(await prisma.phoneCall.count({ where: { phone: UNHEARD, result: "MISSED", adminId: null } })).toBe(1);
    expect(await prisma.notification.count({ where: { type: "order.missed_call", body: { contains: UNHEARD } } })).toBe(1);
  });

  it("leaves a ring a browser logged to that browser", async () => {
    const startedAt = new Date(Date.now() - 20_000);
    await prisma.phoneCall.create({ data: { direction: "IN", phone: HEARD, adminId: me, result: "ANSWERED", startedAt, answeredAt: startedAt, endedAt: new Date() } });
    const out = await recordServerRing({ from: HEARD, startedAt, endedAt: new Date(), answeredElsewhere: false });
    expect(out).toMatchObject({ heardInBrowser: true, answered: true });
    expect(await prisma.phoneCall.count({ where: { phone: HEARD } })).toBe(1);
  });

  it("logs a ring picked up on a phone outside the admin as answered elsewhere, not missed", async () => {
    await recordServerRing({ from: ELSEWHERE, startedAt: new Date(Date.now() - 10_000), endedAt: new Date(), answeredElsewhere: true });
    const rows = await prisma.phoneCall.findMany({ where: { phone: ELSEWHERE } });
    expect(rows.map((r) => r.result)).toEqual(["ELSEWHERE"]);
    expect(await prisma.notification.count({ where: { type: "order.missed_call", body: { contains: ELSEWHERE } } })).toBe(0);
  });
});
