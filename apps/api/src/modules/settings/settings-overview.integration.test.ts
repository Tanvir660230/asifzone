import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SettingsOverview } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asOwner } from "../../test-fixtures";
import { originalSettings } from "./settings-overview";

// Settings › All rules (docs/ALL_RULES.md): what each setting started as, who changed it last, and putting one back.
let before = 48;
beforeAll(async () => {
  before = (await prisma.storeSetting.findUnique({ where: { id: "singleton" } }))?.duplicateOrderHours ?? 48;
});
afterAll(async () => {
  await prisma.storeSetting.update({ where: { id: "singleton" }, data: { duplicateOrderHours: before } });
  await prisma.$disconnect();
});

describe("All rules", () => {
  it("every setting the save accepts has what it started as, in the form it is saved in", () => {
    const start = originalSettings();
    expect(start).toMatchObject({ duplicateOrderHours: 48, courierReturnFeeDhaka: 60, codEnabled: true, returnPolicyKind: "RETURN", returnWindowDays: null, featureOverrides: {}, paperDesign: null, shippingTaxable: expect.any(Boolean) });
  });

  it("names who changed a setting last, and the starting value goes back through the normal save", async () => {
    const owner = await asOwner();
    await owner.patch("/api/settings", { duplicateOrderHours: 12 });
    expect((await owner.patch("/api/settings", { duplicateOrderHours: 24 })).status).toBe(200);
    const seen = (await owner.get("/api/settings/overview")).body as SettingsOverview;
    const [last] = await prisma.configRevision.findMany({ where: { scope: "store-settings" }, orderBy: { createdAt: "desc" }, take: 1, include: { admin: { select: { name: true } } } });
    expect(seen.lastChange.duplicateOrderHours).toEqual({ by: last!.admin?.name ?? null, at: last!.createdAt.toISOString() });

    const back = await owner.patch("/api/settings", { duplicateOrderHours: seen.originals.duplicateOrderHours });
    expect(back.body.settings.duplicateOrderHours).toBe(48);
  });
});
