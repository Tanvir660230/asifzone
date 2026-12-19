import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../../config/prisma";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { RUN, asOwner, cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { pbxTime, recordingFor, safeRecordingUrl, syncPbxCalls, type PbxApiRow, type PbxPageFetcher } from "./pbx-sync.service";

// IP Call BD's call log joined to the admin's own call log: a call logged by a browser gets IP Call BD's record (and its
// recording) without a second row; calls made or taken outside the admin become rows of their own.

const PHONE = `018${String(Date.now()).slice(-8)}`;
const OTHER = `019${String(Date.now()).slice(-8)}`;
const BASE = 1_000_000_000 + (Date.now() % 50_000_000);
let orderId = "";
let staffId = "";
let restore: () => void = () => {};

/** IP Call BD's clock: Bangladesh time, no zone. */
const bd = (d: Date) => new Date(d.getTime() + 6 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const row = (id: number, p: Partial<PbxApiRow> & { at: Date }): PbxApiRow => ({
  id: BASE + id, call_type: "out", caller: PHONE, agent: "33351", duration: 0, status: "ANSWERED",
  call_time: bd(p.at), recording: null, ...p,
});
/** Serves `rows` newest first, `per` a page, as the API does. */
const fake = (rows: PbxApiRow[], calls: number[] = []): PbxPageFetcher => async (page, per) => {
  calls.push(page);
  const sorted = [...rows].sort((a, b) => b.id - a.id);
  return { rows: sorted.slice((page - 1) * per, page * per), totalPages: Math.max(1, Math.ceil(sorted.length / per)) };
};

beforeAll(async () => {
  await prisma.pbxCallRecord.deleteMany({ where: { id: { gte: 1_000_000_000 } } });
  const { variants } = await createStockedProduct({ stocks: [5] });
  orderId = (await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }], { customerPhone: PHONE, customerName: "Pbx Test" })).id;
  staffId = (await prisma.adminUser.create({ data: { name: `Vitest pbx ${RUN}`, email: `pbx-${RUN}@example.test`, passwordHash: "x", role: "STAFF", sipExtension: "33354" } })).id;
  restore = overrideIntegrationsForTests({ IPCALL_AGENT_NAMES: "33353=Tanvir" });
});

afterAll(async () => {
  restore();
  await prisma.pbxCallRecord.deleteMany({ where: { id: { gte: 1_000_000_000 } } });
  await prisma.phoneCall.deleteMany({ where: { phone: { in: [PHONE, OTHER] } } });
  await prisma.notification.deleteMany({ where: { type: "order.missed_call", body: { contains: PHONE } } });
  await prisma.notification.deleteMany({ where: { type: "order.missed_call", body: { contains: OTHER } } });
  await prisma.adminUser.deleteMany({ where: { id: staffId } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("IP Call BD call log", () => {
  it("reads IP Call BD's time as Bangladesh time and keeps only its own recording links", () => {
    expect(pbxTime("2026-12-20 01:13:06")?.toISOString()).toBe("2026-12-19T19:13:06.000Z");
    expect(pbxTime("yesterday")).toBeNull();
    expect(safeRecordingUrl("https://portal.ipcall.bd/voiceapi/recording/?t=abc")).toContain("portal.ipcall.bd");
    expect(safeRecordingUrl("https://evil.example/x.wav")).toBeNull();
    expect(safeRecordingUrl("http://portal.ipcall.bd/x")).toBeNull();
  });

  it("joins a call the browser logged instead of adding it twice, and gives it the recording and talk time", async () => {
    const at = minutesAgo(50);
    const owner = await asOwner();
    const { id } = (await owner.post("/api/phone-calls", { direction: "OUT", phone: PHONE, orderId })).body as { id: string };
    await prisma.phoneCall.update({ where: { id }, data: { startedAt: new Date(at.getTime() + 4_000) } });

    const res = await syncPbxCalls(fake([row(1, { at, duration: 95, recording: "https://portal.ipcall.bd/voiceapi/recording/?t=one" })]));
    expect(res.fetched).toBe(1);
    const calls = await prisma.phoneCall.findMany({ where: { phone: PHONE, direction: "OUT" } });
    expect(calls).toHaveLength(1);
    // The browser's stale RINGING gets IP Call BD's answer; talk time is the billed time.
    expect(calls[0]).toMatchObject({ id, result: "ANSWERED", durationSec: 95 });
    expect((await prisma.pbxCallRecord.findUniqueOrThrow({ where: { id: BASE + 1 } })).phoneCallId).toBe(id);

    const list = await owner.get(`/api/phone-calls?orderId=${orderId}`);
    expect(list.body.items.find((c: { id: string }) => c.id === id)).toMatchObject({ recording: true });
  });

  it("adds calls made in the IP Call app, named by the staff member's extension or the extension names setting", async () => {
    await syncPbxCalls(fake([
      row(2, { at: minutesAgo(40), agent: "33354", status: "NO ANSWER" }),
      row(3, { at: minutesAgo(39), agent: "33353", duration: 30, recording: "https://portal.ipcall.bd/voiceapi/recording/?t=three" }),
    ]));
    const outs = await prisma.phoneCall.findMany({ where: { phone: PHONE, direction: "OUT" }, orderBy: { startedAt: "asc" } });
    expect(outs).toHaveLength(3);
    expect(outs[1]).toMatchObject({ adminId: staffId, result: "NO_ANSWER", agentExtension: null, orderId });
    expect(outs[2]).toMatchObject({ adminId: null, agentExtension: "33353", result: "ANSWERED", durationSec: 30 });

    const log = await (await asOwner()).get(`/api/phone-calls/log?q=${PHONE}`);
    const byId = new Map((log.body.items as { id: string; adminName: string | null }[]).map((c) => [c.id, c.adminName]));
    expect(byId.get(outs[1]!.id)).toBe(`Vitest pbx ${RUN}`);
    expect(byId.get(outs[2]!.id)).toBe("Tanvir");
  });

  it("a ring the server logged as missed becomes answered when IP Call BD says someone took it", async () => {
    const at = minutesAgo(30);
    const missed = await prisma.phoneCall.create({ data: { direction: "IN", phone: PHONE, result: "MISSED", startedAt: new Date(at.getTime() - 2_000) } });
    await syncPbxCalls(fake([row(4, { at, call_type: "in", agent: "33354", duration: 61 })]));
    expect(await prisma.phoneCall.findUniqueOrThrow({ where: { id: missed.id } })).toMatchObject({ result: "ANSWERED", adminId: staffId, durationSec: 61 });
    expect(await prisma.phoneCall.count({ where: { phone: PHONE, direction: "IN" } })).toBe(1);
  });

  it("a fresh missed call rings the bell; one from days ago (the history import) stays off the call-back list", async () => {
    await syncPbxCalls(fake([
      row(5, { at: minutesAgo(3 * 24 * 60), caller: OTHER, call_type: "in", agent: null, status: "Missed" }),
      row(6, { at: minutesAgo(5), caller: OTHER, call_type: "in", agent: null, status: "Missed" }),
      // IP Call BD's second leg of the same ring: no second row.
      row(7, { at: minutesAgo(5), caller: OTHER, call_type: "in", agent: "33354", status: "NO ANSWER", duration: 14 }),
    ]));
    const rings = await prisma.phoneCall.findMany({ where: { phone: OTHER }, orderBy: { startedAt: "asc" } });
    expect(rings).toHaveLength(2);
    expect(rings[0]!.callbackClosedAt).not.toBeNull();
    expect(rings[1]).toMatchObject({ result: "MISSED", callbackClosedAt: null, adminId: null });
    expect(await prisma.notification.count({ where: { type: "order.missed_call", body: { contains: OTHER } } })).toBe(1);
    expect((await prisma.pbxCallRecord.findUniqueOrThrow({ where: { id: BASE + 7 } })).phoneCallId).toBe(rings[1]!.id);
  });

  it("a later sync reads only the first page and adds nothing it already has", async () => {
    const before = await prisma.phoneCall.count({ where: { phone: { in: [PHONE, OTHER] } } });
    const pages: number[] = [];
    const all = [1, 2, 3, 4, 5, 6, 7].map((i) => row(i, { at: minutesAgo(60 - i) }));
    const res = await syncPbxCalls(fake(all, pages));
    expect(res.fetched).toBe(0);
    expect(pages).toEqual([1]);
    expect(await prisma.phoneCall.count({ where: { phone: { in: [PHONE, OTHER] } } })).toBe(before);
  });

  it("plays a recording through the server; only the person on the call or an owner may", async () => {
    const call = await prisma.phoneCall.findFirstOrThrow({ where: { pbxRecords: { some: { id: BASE + 4 } } } });
    await prisma.pbxCallRecord.update({ where: { id: BASE + 4 }, data: { recordingUrl: "https://portal.ipcall.bd/voiceapi/recording/?t=four" } });
    expect(await recordingFor(call.id, staffId, false)).toContain("t=four");
    await expect(recordingFor(call.id, "someone-else", false)).rejects.toMatchObject({ statusCode: 403 });
    const plain = await prisma.phoneCall.create({ data: { direction: "OUT", phone: PHONE, result: "NO_ANSWER" } });
    await expect(recordingFor(plain.id, staffId, true)).rejects.toMatchObject({ statusCode: 404 });

    const realFetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).includes("portal.ipcall.bd")) {
        return new Response(new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]), { status: 200, headers: { "content-type": "audio/wav", "content-length": "8" } });
      }
      return realFetch(input, init);
    });
    try {
      const res = await (await asOwner()).get(`/api/phone-calls/${call.id}/recording`);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toBe("audio/wav");
      expect(spy.mock.calls.some(([u]) => String(u).includes("t=four"))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});
