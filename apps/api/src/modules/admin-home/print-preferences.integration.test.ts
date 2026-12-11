import { describe, it, expect, beforeAll, afterAll } from "vitest";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import request from "supertest";
import { sanitizePrintPrefs, printPrefsParamsSchema } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { app } from "../../app";
import { signAccessToken } from "../../lib/jwt";
import { asOwner } from "../../test-fixtures";
import { getPrintPreferences, markPrintPreferencesUsed, savePrintPreferences, setStorePrintDefault } from "./print-preferences.service";

// Print settings follow the person (docs/superpowers/plans/2026-12-11-print-settings-sync.md): this device → this
// admin's last → the shop default.

const TAG = Date.now().toString(36);
let a: string;
let b: string;
let staff: string;
let defaultsBefore: unknown;

async function makeAdmin(name: string, role: "OWNER" | "STAFF") {
  return (await prisma.adminUser.create({ data: { name, email: `print-${name}-${TAG}@example.com`, passwordHash: await bcrypt.hash("x", 4), role } })).id;
}

beforeAll(async () => {
  a = await makeAdmin("a", "OWNER");
  b = await makeAdmin("b", "OWNER");
  staff = await makeAdmin("staff", "STAFF");
  defaultsBefore = (await prisma.storeSetting.findUnique({ where: { id: "singleton" }, select: { printDefaults: true } }))?.printDefaults ?? null;
  await prisma.storeSetting.upsert({ where: { id: "singleton" }, create: { id: "singleton", printDefaults: {} }, update: { printDefaults: {} } });
});

afterAll(async () => {
  await prisma.storeSetting.update({ where: { id: "singleton" }, data: { printDefaults: defaultsBefore === null ? Prisma.DbNull : (defaultsBefore as object) } });
  await prisma.adminUser.deleteMany({ where: { id: { in: [a, b, staff] } } });
  await prisma.$disconnect();
});

describe("sanitizePrintPrefs", () => {
  it("keeps only valid fields for the page", () => {
    expect(sanitizePrintPrefs("shipping-labels", { copies: 3, offsetXmm: 9, printerDpi: 600, thermal: true, junk: 1 })).toEqual({ copies: 3, thermal: true });
    expect(sanitizePrintPrefs("pick-list", { target: "both", copies: 2 })).toEqual({ target: "both" });
    expect(sanitizePrintPrefs("product-stickers", null)).toEqual({});
    expect(printPrefsParamsSchema.safeParse({ surface: "invoices" }).success).toBe(false);
  });
});

describe("print preferences", () => {
  const PC = "device-pc-0001";
  const PHONE = "device-phone-0001";

  it("starts empty", async () => {
    expect(await getPrintPreferences(a, "shipping-labels", PC)).toEqual({ prefs: {}, source: "none", recent: [], storeDefault: null });
  });

  it("falls back to the shop default", async () => {
    await setStorePrintDefault("shipping-labels", { templateId: "sticker-3x3", copies: 1 });
    const view = await getPrintPreferences(b, "shipping-labels", PC);
    expect(view).toMatchObject({ source: "store", prefs: { templateId: "sticker-3x3", copies: 1 }, storeDefault: { templateId: "sticker-3x3" } });
  });

  it("this device first, then this admin's last from another device", async () => {
    await savePrintPreferences(a, "shipping-labels", PC, { templateId: "sticker-3x3", copies: 1, thermal: true });
    expect(await getPrintPreferences(a, "shipping-labels", PC)).toMatchObject({ source: "device", prefs: { copies: 1, thermal: true } });
    expect(await getPrintPreferences(a, "shipping-labels", PHONE)).toMatchObject({ source: "account", prefs: { copies: 1 } });
    expect(await getPrintPreferences(a, "shipping-labels")).toMatchObject({ source: "account" });

    // The phone saving its own setup does not change what the PC opens with.
    await savePrintPreferences(a, "shipping-labels", PHONE, { templateId: "a4-6up", copies: 2, thermal: false });
    expect(await getPrintPreferences(a, "shipping-labels", PC)).toMatchObject({ source: "device", prefs: { templateId: "sticker-3x3", copies: 1 } });
    expect(await getPrintPreferences(a, "shipping-labels", PHONE)).toMatchObject({ source: "device", prefs: { templateId: "a4-6up", copies: 2 } });
    // Another page is untouched.
    expect((await getPrintPreferences(a, "pick-list", PC)).source).toBe("none");
  });

  it("keeps the last 3 printed setups, newest first, without repeats", async () => {
    for (const copies of [1, 2, 3, 4]) await markPrintPreferencesUsed(a, "product-stickers", { size: "50x25", dpi: 203, showPrice: false, ...{ junk: copies } });
    expect((await getPrintPreferences(a, "product-stickers", PC)).recent).toEqual([{ size: "50x25", dpi: 203, showPrice: false }]);
    for (const dpi of [203, 300] as const) await markPrintPreferencesUsed(a, "product-stickers", { size: "50x25", dpi, showPrice: false });
    await markPrintPreferencesUsed(a, "product-stickers", { size: "38x25", dpi: 203 });
    await markPrintPreferencesUsed(a, "product-stickers", { size: "40x30", dpi: 203 });
    const recent = (await getPrintPreferences(a, "product-stickers", PC)).recent;
    expect(recent).toEqual([{ size: "40x30", dpi: 203 }, { size: "38x25", dpi: 203 }, { size: "50x25", dpi: 300, showPrice: false }]);
  });

  it("remembers at most 10 devices, dropping the one used longest ago", async () => {
    for (let i = 0; i < 11; i++) await savePrintPreferences(b, "pick-list", `device-many-${String(i).padStart(4, "0")}`, { target: i % 2 ? "pick" : "sheets" });
    const stored = (await prisma.adminUser.findUniqueOrThrow({ where: { id: b }, select: { printPreferences: true } })).printPreferences as Record<string, { devices: Record<string, unknown> }>;
    const keys = Object.keys(stored["pick-list"]!.devices);
    expect(keys).toHaveLength(10);
    expect(keys).not.toContain("device-many-0000");
    expect(keys).toContain("device-many-0010");
  });

  it("drops a stored field that is no longer valid", async () => {
    await prisma.adminUser.update({
      where: { id: staff },
      data: { printPreferences: { "shipping-labels": { last: { offsetXmm: 50, copies: 2 }, devices: {}, recent: [{ copies: 99 }] } } },
    });
    expect(await getPrintPreferences(staff, "shipping-labels", PC)).toMatchObject({ source: "account", prefs: { copies: 2 }, recent: [] });
  });

  it("a save and a print landing together both keep their part (no lost update)", async () => {
    // Printing sends the settings and the "used" mark at the same moment; each rewrites the admin's JSON.
    for (let round = 0; round < 5; round++) {
      const copies = round + 2;
      await Promise.all([
        savePrintPreferences(staff, "shipping-labels", PC, { templateId: "sticker-76x76", copies }),
        markPrintPreferencesUsed(staff, "shipping-labels", { templateId: "sticker-76x76", copies }),
        savePrintPreferences(staff, "pick-list", PC, { target: round % 2 ? "pick" : "sheets" }),
      ]);
      const labels = await getPrintPreferences(staff, "shipping-labels", PC);
      expect(labels.prefs).toMatchObject({ copies });
      expect(labels.recent[0]).toMatchObject({ copies });
      expect((await getPrintPreferences(staff, "pick-list", PC)).prefs).toEqual({ target: round % 2 ? "pick" : "sheets" });
    }
  });

  it("serves it over HTTP; only settings.manage sets the shop default", async () => {
    const owner = await asOwner();
    const saved = await owner.put("/api/v1/admin/print-preferences/pick-list", { device: PC, prefs: { target: "pick" } });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ source: "device", prefs: { target: "pick" } });
    expect((await owner.get(`/api/v1/admin/print-preferences/pick-list?device=${PC}`)).body).toMatchObject({ prefs: { target: "pick" } });
    expect((await owner.post("/api/v1/admin/print-preferences/pick-list/used", { prefs: { target: "pick" } })).status).toBe(200);
    expect((await owner.put("/api/v1/admin/print-defaults/pick-list", { prefs: { target: "both" } })).body).toMatchObject({ storeDefault: { target: "both" } });

    expect((await owner.get("/api/v1/admin/print-preferences/invoices")).status).toBe(400);
    expect((await owner.put("/api/v1/admin/print-preferences/pick-list", { device: "BAD KEY", prefs: {} })).status).toBe(400);

    const csrf = "print-test-csrf";
    const asStaff = request(app)
      .put("/api/v1/admin/print-defaults/pick-list")
      .set("Cookie", [`access_token=${signAccessToken({ adminId: staff, role: "STAFF" })}`, `csrf_token=${csrf}`])
      .set("X-CSRF-Token", csrf)
      .send({ prefs: { target: "sheets" } });
    expect((await asStaff).status).toBe(403);
  });
});
