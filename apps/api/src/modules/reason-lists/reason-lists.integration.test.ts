import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REASON_LISTS, type ReasonLists, type StaffReason } from "@clothing-brand/shared";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { asOwner } from "../../test-fixtures";
import { pickReason } from "./reason-lists.service";

// Settings › Reasons (docs/REASON_LISTS.md): the store's own reasons, who may change them, and the change history.

const clear = async () => {
  await prisma.reasonList.deleteMany({ where: { list: { in: [...REASON_LISTS] } } });
  await prisma.configRevision.deleteMany({ where: { scope: "reason-lists" } });
};
const CSRF = "vitest-csrf";
let staffId = "";
beforeAll(async () => {
  await clear();
  staffId = (await prisma.adminUser.create({ data: { name: "Reason picker", email: `reasons-${Date.now().toString(36)}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
});
afterAll(async () => {
  await clear();
  await prisma.adminUser.deleteMany({ where: { id: staffId } });
  await prisma.$disconnect();
});

const own: StaffReason = { id: "own_exam2027", label: "After the exam", meaning: "ON_A_DATE", hidden: false };
const body = (items: StaffReason[], version: string | null) => ({ items: items.map(({ id, label, meaning, hidden }) => ({ id, label, meaning, hidden })), version });

describe("reason lists over HTTP", () => {
  it("staff read the built-in lists but can't change them; the owner adds one, and the change can be put back", async () => {
    const auth = (r: request.Test) => r.set("Cookie", [`access_token=${signAccessToken({ adminId: staffId, role: "STAFF" })}`, `csrf_token=${CSRF}`]).set("X-CSRF-Token", CSRF);
    const staff = { get: (u: string) => auth(request(app).get(u)), put: (u: string, b: object) => auth(request(app).put(u)).send(b) };
    const read = await staff.get("/api/reason-lists");
    expect(read.status).toBe(200);
    const lists = read.body.lists as ReasonLists;
    expect(lists.hold).toMatchObject({ version: null });
    expect((await staff.put("/api/reason-lists/hold", body(lists.hold.items, null))).status).toBe(403);

    const owner = await asOwner();
    const saved = await owner.put("/api/reason-lists/hold", body([own, ...lists.hold.items], null));
    expect(saved.status).toBe(200);
    expect(saved.body.lists.hold.items[0]).toEqual(own);
    expect(await pickReason("hold", own.id, "OTHER")).toEqual({ meaning: "ON_A_DATE", label: "After the exam" });
    expect(await pickReason("hold", "AWAY", "AWAY")).toEqual({ meaning: "AWAY", label: null });
    // A reason the list never had: what was sent with it counts.
    expect(await pickReason("hold", "own_gone00", "DECIDING")).toEqual({ meaning: "DECIDING", label: null });

    // A page opened before that save doesn't overwrite it.
    const late = await owner.put("/api/reason-lists/hold", body(lists.hold.items, null));
    expect(late.status).toBe(409);
    const wrong = await owner.put("/api/reason-lists/hold", body([{ ...own, meaning: "HOLIDAY" }, ...lists.hold.items], saved.body.lists.hold.version));
    expect(wrong.status).toBe(400);

    const history = await owner.get("/api/reason-lists/history");
    expect(history.body.items).toHaveLength(1);
    expect(history.body.items[0].entityId).toBe("hold");
    const back = await owner.post(`/api/reason-lists/history/${history.body.items[0].id}/restore`, {});
    expect(back.status).toBe(200);
    // Put back: the own reason is hidden, not lost.
    const after = back.body.lists.hold.items as StaffReason[];
    expect(after.filter((r) => !r.hidden).map((r) => r.id)).toEqual(["ON_A_DATE", "AFTER_PAYDAY", "AWAY", "DECIDING", "OTHER"]);
    expect(after.find((r) => r.id === own.id)).toMatchObject({ hidden: true });
    expect((await owner.put("/api/reason-lists/nope", body(after, null))).status).toBe(400);
  });
});
