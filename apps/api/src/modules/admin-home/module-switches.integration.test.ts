import { afterAll, describe, expect, it } from "vitest";
import { OWNER_SWITCHABLE_FLAGS, resolveFeatureFlags } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asOwner } from "../../test-fixtures";
import { FEATURE_WRITE_GATES, gatedFlagFor } from "../../middlewares/feature-write-gate";
import { updateSettings } from "../settings/settings.service";
import { storeCapabilities } from "./store-capabilities.service";

// Owner-switchable modules (audit 2026-12-19): an unused module can be hidden; it takes no new changes, but reads and the
// website's own calls keep working, and nothing is deleted.

afterAll(async () => {
  await updateSettings({ featureOverrides: {} });
  await prisma.$disconnect();
});

describe("which requests a module switch covers", () => {
  it("only changes to the module, never reads or the website's own calls", () => {
    expect(gatedFlagFor("POST", "/api/coupons")).toBe("coupons");
    expect(gatedFlagFor("PATCH", "/api/coupons/abc")).toBe("coupons");
    expect(gatedFlagFor("GET", "/api/coupons")).toBeNull();
    expect(gatedFlagFor("POST", "/api/coupons/validate")).toBeNull();
    expect(gatedFlagFor("POST", "/api/coupons/best")).toBeNull();
    expect(gatedFlagFor("POST", "/api/bundles/preview")).toBeNull();
    expect(gatedFlagFor("POST", "/api/v1/finance/payroll/runs")).toBe("payroll");
    expect(gatedFlagFor("POST", "/api/v1/purchasing/purchase-orders/x/approve")).toBe("purchase-orders");
    expect(gatedFlagFor("POST", "/api/v1/purchasing/suppliers")).toBeNull();
    expect(gatedFlagFor("POST", "/api/couponsx")).toBeNull();
  });

  it("every gate names an owner-switchable module that is on by default", () => {
    for (const gate of FEATURE_WRITE_GATES) {
      expect(OWNER_SWITCHABLE_FLAGS).toContain(gate.flag);
      expect(resolveFeatureFlags("", {}).has(gate.flag)).toBe(true);
    }
  });
});

describe("switching a module off", () => {
  it("coupons off: new coupons are refused, existing ones still read and apply; on again works", async () => {
    const owner = await asOwner();
    const code = `SW${Date.now().toString(36).toUpperCase()}`;
    const made = await owner.post("/api/coupons", { code, type: "PERCENTAGE", value: 10, isActive: true });
    expect(made.status).toBe(201);

    expect((await owner.patch("/api/settings", { featureOverrides: { coupons: false } })).status).toBe(200);
    expect((await storeCapabilities()).features).not.toContain("coupons");

    const refused = await owner.post("/api/coupons", { code: `${code}X`, type: "PERCENTAGE", value: 10, isActive: true });
    expect(refused.status).toBe(403);
    expect(refused.body.details).toMatchObject({ code: "FEATURE_OFF", feature: "coupons" });

    // Reads stay open and the code still exists — nothing was deleted.
    const list = await owner.get(`/api/coupons?search=${code}`);
    expect(list.status).toBe(200);
    expect(await prisma.coupon.count({ where: { code } })).toBe(1);

    // The website's own check is not refused by the switch.
    const check = await owner.post("/api/coupons/validate", { code, subtotal: 1000 });
    expect(check.status).not.toBe(403);

    expect((await owner.patch("/api/settings", { featureOverrides: {} })).status).toBe(200);
    expect((await owner.post("/api/coupons", { code: `${code}Y`, type: "PERCENTAGE", value: 10, isActive: true })).status).toBe(201);
    await prisma.coupon.deleteMany({ where: { code: { startsWith: code } } });
  });
});
