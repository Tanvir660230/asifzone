import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { Prisma } from "@prisma/client";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { TAX_SETTING_ID } from "../../domain/pricing/pricing-config";
import { asOwner, ownerId } from "../../test-fixtures";
import { invalidateSettingsCache } from "./settings.service";

// Settings › Change history (docs/modules/configuration): every save records the fields it changed with their values
// before and after; any change can be put back, which is itself a new change. Nothing in the history is rewritten.

let storeSnapshot: Awaited<ReturnType<typeof prisma.storeSetting.findUnique>>;
let taxSnapshot: Awaited<ReturnType<typeof prisma.taxSetting.findUnique>>;
const started = new Date();
let taglineRevisionId = "";

beforeAll(async () => {
  storeSnapshot = await prisma.storeSetting.findUnique({ where: { id: "singleton" } });
  taxSnapshot = await prisma.taxSetting.findUnique({ where: { id: TAX_SETTING_ID } });
});

afterAll(async () => {
  if (storeSnapshot) {
    const store = { ...storeSnapshot, storefrontDesign: storeSnapshot.storefrontDesign ?? Prisma.DbNull, printDefaults: storeSnapshot.printDefaults ?? Prisma.DbNull, labelWording: storeSnapshot.labelWording ?? Prisma.DbNull, paperDesign: storeSnapshot.paperDesign ?? Prisma.DbNull, newOrderForm: storeSnapshot.newOrderForm ?? Prisma.DbNull, orderStatusWords: storeSnapshot.orderStatusWords ?? Prisma.DbNull, featureOverrides: (storeSnapshot.featureOverrides ?? {}) as Prisma.InputJsonValue };
    await prisma.storeSetting.upsert({ where: { id: store.id }, create: store, update: store });
  }
  if (taxSnapshot) await prisma.taxSetting.upsert({ where: { id: taxSnapshot.id }, create: taxSnapshot, update: taxSnapshot });
  await prisma.configRevision.deleteMany({ where: { createdAt: { gte: started } } });
  await invalidateSettingsCache();
});

async function latest() {
  return prisma.configRevision.findFirstOrThrow({ where: { scope: "store-settings" }, orderBy: { createdAt: "desc" } });
}

describe("Settings › Change history", () => {
  it("records only the fields a save changed, with who changed them", async () => {
    const owner = await asOwner();
    await owner.patch("/api/settings", { tagline: "Before tagline", stuckInTransitDays: 6, shippingTaxable: true }).expect(200);
    const res = await owner.patch("/api/settings", { tagline: "After tagline", stuckInTransitDays: 6, shippingTaxable: false });
    expect(res.status).toBe(200);

    const rev = await latest();
    taglineRevisionId = rev.id;
    expect(rev.adminId).toBe(await ownerId());
    expect(rev.restoredFromId).toBeNull();
    // stuckInTransitDays was sent but unchanged → not recorded; shippingTaxable lives in TaxSetting and is recorded too.
    expect(rev.changes).toEqual([
      { field: "tagline", before: "Before tagline", after: "After tagline" },
      { field: "shippingTaxable", before: true, after: false },
    ]);
  });

  it("a save that changes nothing records nothing", async () => {
    const owner = await asOwner();
    const before = await prisma.configRevision.count();
    await owner.patch("/api/settings", { tagline: "After tagline" }).expect(200);
    expect(await prisma.configRevision.count()).toBe(before);
  });

  it("lists the history newest first, with the admin's name, one page at a time", async () => {
    const owner = await asOwner();
    // Two changes of its own, so there is always a second page whatever the database held before.
    await owner.patch("/api/settings", { supportHours: "Sat-Thu 10-8" }).expect(200);
    await owner.patch("/api/settings", { supportHours: "Every day 10-10" }).expect(200);
    const res = await owner.get("/api/settings/history?limit=1");
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].changes[0]).toMatchObject({ field: "supportHours", before: "Sat-Thu 10-8", after: "Every day 10-10" });
    expect(typeof res.body.items[0].adminName).toBe("string");
    expect(res.body.nextCursor).toBe(res.body.items[0].id);
    expect(res.body.notRestorable).toContain("logoUrl");

    const next = await owner.get(`/api/settings/history?limit=1&before=${res.body.nextCursor}`);
    expect(next.body.items[0].id).not.toBe(res.body.items[0].id);
  });

  it("puts back a change's old values as a new change, enforced on the next read", async () => {
    const owner = await asOwner();
    const target = await prisma.configRevision.findUniqueOrThrow({ where: { id: taglineRevisionId } });
    const res = await owner.post(`/api/settings/history/${target.id}/restore`);
    expect(res.status).toBe(200);
    expect(res.body.settings.tagline).toBe("Before tagline");
    expect(res.body.settings.shippingTaxable).toBe(true);
    expect(res.body.skipped).toEqual([]);

    // Saved for real (fresh read, not the response) and in the tax authority.
    await invalidateSettingsCache();
    const read = await owner.get("/api/settings");
    expect(read.body.settings.tagline).toBe("Before tagline");
    expect((await prisma.taxSetting.findUniqueOrThrow({ where: { id: TAX_SETTING_ID } })).shippingTaxable).toBe(true);

    // The history keeps the original change untouched and adds the put-back.
    const restoreRev = await latest();
    expect(restoreRev.restoredFromId).toBe(target.id);
    expect(restoreRev.changes).toEqual([
      { field: "tagline", before: "After tagline", after: "Before tagline" },
      { field: "shippingTaxable", before: false, after: true },
    ]);
    expect((await prisma.configRevision.findUniqueOrThrow({ where: { id: target.id } })).changes).toEqual(target.changes);

    // The audit row is written after the response (fire-and-forget), so give it a moment.
    await expect.poll(() => prisma.auditLog.count({ where: { action: "settings.restore", entityId: target.id } })).toBe(1);
  });

  it("skips images (their old file is gone) and refuses a change with nothing else to put back", async () => {
    const owner = await asOwner();
    const rev = await prisma.configRevision.create({
      data: { scope: "store-settings", changes: [{ field: "logoUrl", before: "/uploads/site/old.webp", after: "/uploads/site/new.webp" }] },
    });
    const res = await owner.post(`/api/settings/history/${rev.id}/restore`);
    expect(res.status).toBe(409);
    expect(res.body.details?.code).toBe("NOTHING_TO_RESTORE");
  });

  it("refuses an old value the rules no longer allow, and changes nothing", async () => {
    const owner = await asOwner();
    const rev = await prisma.configRevision.create({
      data: { scope: "store-settings", changes: [{ field: "stuckInTransitDays", before: 99, after: 6 }] },
    });
    const count = await prisma.configRevision.count();
    const res = await owner.post(`/api/settings/history/${rev.id}/restore`);
    expect([res.status, res.body.details?.code]).toEqual([409, "RESTORE_INVALID"]);
    expect(await prisma.configRevision.count()).toBe(count);
  });

  it("is for owners only (settings.manage), checked on the server", async () => {
    const staff = await prisma.adminUser.create({
      data: { name: "History staff", email: `history-staff-${Date.now()}@example.com`, passwordHash: "x", role: "STAFF" },
    });
    try {
      const cookie = [`access_token=${signAccessToken({ adminId: staff.id, role: "STAFF" })}`, "csrf_token=t"];
      const list = await request(app).get("/api/settings/history").set("Cookie", cookie);
      expect(list.status).toBe(403);
      const target = await latest();
      const put = await request(app).post(`/api/settings/history/${target.id}/restore`).set("Cookie", cookie).set("X-CSRF-Token", "t");
      expect(put.status).toBe(403);
      expect(await request(app).get("/api/settings/history").then((r) => r.status)).toBe(401);
    } finally {
      await prisma.adminUser.delete({ where: { id: staff.id } });
    }
  });
});
