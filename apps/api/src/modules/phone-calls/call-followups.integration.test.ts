import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { RUN, asOwner, cleanupFixtures } from "../../test-fixtures";
import { missedCallsToReturn } from "./call-followups.service";

// After a call (2026-12-03 plan, PR 4): the call-back list of numbers nobody reached, and the note staff write on a call.

const tail = String(Date.now()).slice(-7);
const RANG = `0191${tail}`; // rang twice (each ring logged by two browsers), never called back
const CALLED_BACK = `0192${tail}`; // rang, then we called them
const ANSWERED_LATER = `0193${tail}`; // rang, then rang again and was answered
const OLD = `0194${tail}`; // rang 40 days ago (past the call-back window)
const PHONES = [RANG, CALLED_BACK, ANSWERED_LATER, OLD];
let otherAdminId = "";

beforeAll(async () => {
  otherAdminId = (await prisma.adminUser.create({ data: { name: `Vitest followups ${RUN}`, email: `followups-${RUN}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
  const ago = (min: number) => new Date(Date.now() - min * 60_000);
  const missed = (phone: string, min: number) => ({ direction: "IN", phone, result: "MISSED", startedAt: ago(min), endedAt: ago(min) });
  await prisma.phoneCall.createMany({
    data: [
      missed(RANG, 60), missed(RANG, 60), missed(RANG, 20), missed(RANG, 20),
      missed(CALLED_BACK, 50), { direction: "OUT", phone: CALLED_BACK, result: "NO_ANSWER", startedAt: ago(40) },
      missed(ANSWERED_LATER, 50), { direction: "IN", phone: ANSWERED_LATER, result: "ANSWERED", startedAt: ago(30), answeredAt: ago(30) },
      missed(OLD, 40 * 24 * 60),
    ],
  });
});

afterAll(async () => {
  await prisma.phoneCall.deleteMany({ where: { phone: { in: PHONES } } });
  await prisma.phoneCall.deleteMany({ where: { adminId: otherAdminId } });
  await prisma.adminUser.deleteMany({ where: { id: otherAdminId } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("missed calls to return", () => {
  it("lists only numbers nobody reached since, counting each ring once", async () => {
    const mine = (await missedCallsToReturn()).filter((m) => PHONES.includes(m.phone));
    expect(mine).toEqual([expect.objectContaining({ phone: RANG, rings: 2 })]);
  });

  it("is served at /missed and counted in the live strip", async () => {
    const owner = await asOwner();
    const list = await owner.get("/api/phone-calls/missed");
    expect(list.status).toBe(200);
    expect(list.body.items.some((m: { phone: string }) => m.phone === RANG)).toBe(true);
    const live = await owner.get("/api/phone-calls/live");
    expect(live.body.missedOpen).toBeGreaterThanOrEqual(1);
  });
});

describe("call note", () => {
  it("the person on the call writes it; it shows on the order's calls and the number's history", async () => {
    const owner = await asOwner();
    const started = await owner.post("/api/phone-calls").send({ direction: "OUT", phone: RANG });
    const id = started.body.id as string;
    expect((await owner.put(`/api/phone-calls/${id}/note`, { note: "  Wants size L, will pay on delivery " })).status).toBe(200);
    expect((await prisma.phoneCall.findUnique({ where: { id } }))?.note).toBe("Wants size L, will pay on delivery");
    const history = await owner.get(`/api/phone-calls/timeline?phone=${RANG}`);
    expect(history.body.events.find((e: { id: string }) => e.id === `c:${id}`)).toMatchObject({ text: "Wants size L, will pay on delivery" });
    await owner.put(`/api/phone-calls/${id}/note`, { note: "" });
    expect((await prisma.phoneCall.findUnique({ where: { id } }))?.note).toBeNull();
  });

  it("nobody else can write on someone's call", async () => {
    const theirs = await prisma.phoneCall.create({ data: { direction: "OUT", phone: RANG, adminId: otherAdminId } });
    const res = await (await asOwner()).put(`/api/phone-calls/${theirs.id}/note`, { note: "x" });
    expect(res.status).toBe(403);
  });
});
