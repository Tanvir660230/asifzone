import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { getProviders } from "../../providers/registry";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { autoCallHookToken, autoCallSummary, parseAutoCallHookToken, placeAutoConfirmCalls, type VoiceCaller } from "./auto-confirm-call.service";
import { noteMissedCall } from "./phone-calls.service";

// Automatic confirmation calls: IP Call BD rings new website COD orders; press 1 confirms, press 2 asks for staff.
// And the "we'll call you back" SMS after a missed call.

const tail = String(Date.now()).slice(-7);
const PHONES = ["0171" + tail, "0181" + tail, "0191" + tail, "0161" + tail];
/** Noon in Dhaka, today: inside calling hours whatever the clock says. */
const NOON = (() => {
  const d = new Date(Date.now() + 6 * 3_600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 6, 0, 0));
})();
const ids: string[] = [];
let variantId = "";
let restore: () => void = () => {};

async function websiteOrder(phone: string, minutesBeforeNoon = 30) {
  const o = await placeOrder([{ variantId, quantity: 1 }], { customerPhone: phone, customerName: "Auto Call", paymentMethod: "COD" });
  await prisma.order.update({ where: { id: o.id }, data: { createdAt: new Date(NOON.getTime() - minutesBeforeNoon * 60_000) } });
  ids.push(o.id);
  return o;
}

const recorder = () => {
  const calls: Parameters<VoiceCaller>[0][] = [];
  const call: VoiceCaller = async (input) => {
    calls.push(input);
  };
  return { calls, call };
};

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [50] });
  variantId = variants[0]!.id;
  restore = overrideIntegrationsForTests({ IPCALL_CONFIRM_CALL: "on", IPCALL_CONFIRM_VOICE: "v14_test", IPCALL_CONFIRM_DAILY_LIMIT: "500", IPCALL_API_KEY: "k" });
});

afterAll(async () => {
  restore();
  await prisma.autoConfirmCall.deleteMany({ where: { orderId: { in: ids } } });
  await prisma.notification.deleteMany({ where: { type: { in: ["order.call_requested", "order.missed_call"] }, body: { contains: tail } } });
  await prisma.phoneCall.deleteMany({ where: { phone: { in: PHONES } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("automatic confirmation calls", () => {
  it("signs the webhook token for one call only", () => {
    const token = autoCallHookToken("abc123");
    expect(parseAutoCallHookToken(token)).toBe("abc123");
    expect(parseAutoCallHookToken(token.replace("abc123", "abc124"))).toBeNull();
    expect(parseAutoCallHookToken("abc123.short")).toBeNull();
  });

  it("calls a new website COD order once, not too early, not staff orders, and only in calling hours", async () => {
    const due = await websiteOrder(PHONES[0]!);
    const fresh = await websiteOrder(PHONES[1]!, 2); // placed 2 minutes ago: not yet
    const staffTouched = await websiteOrder(PHONES[2]!);
    await prisma.orderStatusHistory.create({ data: { orderId: staffTouched.id, status: "PENDING", note: "On hold", changedByAdminId: await ownerId() } });

    const night = recorder();
    await placeAutoConfirmCalls(night.call, new Date(NOON.getTime() + 11 * 3_600_000)); // 11 pm in Dhaka
    expect(night.calls).toHaveLength(0);

    const { calls, call } = recorder();
    await placeAutoConfirmCalls(call, NOON);
    const numbers = calls.map((c) => c.number);
    expect(numbers).toContain(PHONES[0]);
    expect(numbers).not.toContain(PHONES[1]);
    expect(numbers).not.toContain(PHONES[2]);
    const mine = calls.find((c) => c.number === PHONES[0])!;
    expect(mine).toMatchObject({ campaign: "v14_test", data: due.orderNumber });
    expect(mine.webhook).toMatch(/\/api\/ipcall\/voice-hook\/[^/]+\.[A-Za-z0-9_-]{22}$/);

    // Never twice.
    const again = recorder();
    await placeAutoConfirmCalls(again.call, new Date(NOON.getTime() + 60_000));
    expect(again.calls.map((c) => c.number)).not.toContain(PHONES[0]);
    expect(await prisma.autoConfirmCall.count({ where: { orderId: due.id } })).toBe(1);
    expect(await prisma.autoConfirmCall.count({ where: { orderId: fresh.id } })).toBe(0);
  });

  it("stops at the day's limit and counts a refused call as failed", async () => {
    const o = await websiteOrder(PHONES[3]!);
    const undo = overrideIntegrationsForTests({ IPCALL_CONFIRM_DAILY_LIMIT: "1" });
    try {
      const { calls, call } = recorder();
      await placeAutoConfirmCalls(call, NOON); // today already has a call: no room
      expect(calls.map((c) => c.number)).not.toContain(PHONES[3]);
    } finally {
      undo();
    }
    const refused: VoiceCaller = async () => {
      throw new Error("IP Call BD refused the call: Insufficient balance");
    };
    await placeAutoConfirmCalls(refused, NOON);
    expect(await prisma.autoConfirmCall.findUniqueOrThrow({ where: { orderId: o.id } })).toMatchObject({ status: "FAILED", error: expect.stringContaining("Insufficient balance") });
  });

  it("press 1 confirms the order once; a forged token changes nothing", async () => {
    const order = await prisma.order.findFirstOrThrow({ where: { customerPhone: PHONES[0] } });
    const row = await prisma.autoConfirmCall.findUniqueOrThrow({ where: { orderId: order.id } });
    const hook = `/api/ipcall/voice-hook/${autoCallHookToken(row.id)}`;

    expect((await request(app).post(`/api/ipcall/voice-hook/${row.id}.AAAAAAAAAAAAAAAAAAAAAA`).send({ DTMF: "1" })).status).toBe(404);

    const ringing = await request(app).post(hook).send({ id: "782394", status_code: "0", status: "Ringing", DTMF: "", data: order.orderNumber });
    expect(ringing.status).toBe(200);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING");

    const pressed = await request(app).post(hook).send({ id: "782394", status_code: "1", status: "Answered", DTMF: "1", data: order.orderNumber });
    expect(pressed.body).toMatchObject({ ok: true, outcome: "CONFIRMED" });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("CONFIRMED");
    const attempts = await prisma.orderConfirmationAttempt.findMany({ where: { orderId: order.id } });
    expect(attempts).toEqual([expect.objectContaining({ outcome: "CONFIRMED", adminId: null })]);

    // A repeat report (or a 2 after the 1) changes nothing.
    await request(app).post(hook).send({ status: "Answered", DTMF: "2" });
    expect(await prisma.orderConfirmationAttempt.count({ where: { orderId: order.id } })).toBe(1);
    expect(await prisma.autoConfirmCall.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ outcome: "CONFIRMED", dtmf: "1", providerId: "782394", status: "ANSWERED" });
  });

  it("press 2 puts the order in Call now with a bell entry, and the day's summary counts it", async () => {
    const o = await websiteOrder("0151" + tail);
    PHONES.push("0151" + tail);
    const row = await prisma.autoConfirmCall.create({ data: { orderId: o.id, phone: "0151" + tail, status: "REQUESTED", requestedAt: NOON } });
    const res = await request(app).post(`/api/ipcall/voice-hook/${autoCallHookToken(row.id)}`).type("form").send({ status: "Answered", DTMF: "2" });
    expect(res.body.outcome).toBe("WANTS_CALL");
    const order = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(order.status).toBe("PENDING");
    expect(order.followUpAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { type: "order.call_requested", body: { contains: o.orderNumber } } })).toBe(1);

    const summary = await autoCallSummary(NOON);
    expect(summary.ready).toBe(true);
    expect(summary.today.confirmed).toBeGreaterThanOrEqual(1);
    expect(summary.today.wantsCall).toBeGreaterThanOrEqual(1);
    expect(summary.today.failed).toBeGreaterThanOrEqual(1);
  });

  it("an unanswered call leaves the order to staff", async () => {
    const o = await websiteOrder("0131" + tail);
    PHONES.push("0131" + tail);
    const row = await prisma.autoConfirmCall.create({ data: { orderId: o.id, phone: "0131" + tail, status: "REQUESTED", requestedAt: NOON } });
    await request(app).post(`/api/ipcall/voice-hook/${autoCallHookToken(row.id)}`).send({ status: "No Answer" });
    expect(await prisma.autoConfirmCall.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "UNANSWERED", outcome: null });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("PENDING");
    expect(await prisma.orderConfirmationAttempt.count({ where: { orderId: o.id } })).toBe(0);
  });

  it("calls once more after two hours with no reply, only when on, never a third time or after staff stepped in", async () => {
    const quiet = await websiteOrder("0152" + tail, 200);
    const handled = await websiteOrder("0153" + tail, 200);
    PHONES.push("0152" + tail, "0153" + tail);
    const firstAt = new Date(NOON.getTime() - 150 * 60_000);
    const quietRow = await prisma.autoConfirmCall.create({ data: { orderId: quiet.id, phone: "0152" + tail, status: "REQUESTED", requestedAt: firstAt } });
    await prisma.autoConfirmCall.create({ data: { orderId: handled.id, phone: "0153" + tail, status: "REQUESTED", requestedAt: firstAt } });
    await prisma.orderStatusHistory.create({ data: { orderId: handled.id, status: "PENDING", note: "Called", changedByAdminId: await ownerId() } });

    const off = recorder();
    await placeAutoConfirmCalls(off.call, NOON);
    expect(off.calls.map((c) => c.number)).not.toContain("0152" + tail);

    const undo = overrideIntegrationsForTests({ IPCALL_CONFIRM_RETRY: "on" });
    try {
      const on = recorder();
      await placeAutoConfirmCalls(on.call, NOON);
      const numbers = on.calls.map((c) => c.number);
      expect(numbers).toContain("0152" + tail);
      expect(numbers).not.toContain("0153" + tail);
      expect((await prisma.autoConfirmCall.findUniqueOrThrow({ where: { id: quietRow.id } })).retriedAt).toEqual(NOON);

      const third = recorder();
      await placeAutoConfirmCalls(third.call, new Date(NOON.getTime() + 3 * 3_600_000));
      expect(third.calls.map((c) => c.number)).not.toContain("0152" + tail);
    } finally {
      undo();
    }
  });

  it("a call with no result after 30 minutes counts as no reply, and a late press still works", async () => {
    const o = await websiteOrder("0141" + tail);
    PHONES.push("0141" + tail);
    const row = await prisma.autoConfirmCall.create({ data: { orderId: o.id, phone: "0141" + tail, status: "REQUESTED", requestedAt: NOON } });
    const soon = await autoCallSummary(new Date(NOON.getTime() + 10 * 60_000));
    const later = await autoCallSummary(new Date(NOON.getTime() + 31 * 60_000));
    expect(later.today.noReply - soon.today.noReply).toBeGreaterThanOrEqual(1);
    expect(later.today.called).toBe(soon.today.called);

    await request(app).post(`/api/ipcall/voice-hook/${autoCallHookToken(row.id)}`).send({ status: "Answered", DTMF: "1" });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("CONFIRMED");
    const after = await autoCallSummary(new Date(NOON.getTime() + 32 * 60_000));
    expect(after.today.noReply).toBe(later.today.noReply - 1);
  });
});

describe("SMS after a missed call", () => {
  it("tells the caller we'll call back, once in 12 hours, only when on", async () => {
    const phone = "0172" + tail;
    PHONES.push(phone);
    const send = vi.spyOn(getProviders().sms, "send").mockResolvedValue(undefined as never);
    const flush = () => new Promise((r) => setTimeout(r, 300));
    const ring = async (at: Date) => {
      await prisma.notification.deleteMany({ where: { type: "order.missed_call", body: { contains: phone } } });
      await prisma.phoneCall.create({ data: { direction: "IN", phone, result: "MISSED", startedAt: at } });
      await noteMissedCall(phone, at);
      await flush();
    };
    try {
      await ring(new Date(Date.now() - 3 * 3_600_000));
      expect(send).not.toHaveBeenCalled(); // off by default

      const undo = overrideIntegrationsForTests({ IPCALL_MISSED_SMS: "on" });
      try {
        await ring(new Date(Date.now() - 2 * 3_600_000));
        await ring(new Date(Date.now() - 60 * 60_000));
        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0]![0]).toMatchObject({ to: phone });
        expect(send.mock.calls[0]![0].body).toContain("কল ব্যাক");
      } finally {
        undo();
      }
    } finally {
      send.mockRestore();
    }
  });
});
