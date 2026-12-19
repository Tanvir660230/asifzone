import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner } from "../../test-fixtures";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { getSkuSettings, restoreSkuSettingsRevision, updateSkuSettings } from "./sku.service";

// ERP OS W2: the SKU prefix and pattern keep a change history (who, before, after); a change can be put back.

const tag = `skuhist${Date.now()}`;
let ownerId: string;
let start: { skuPrefix: string; skuPattern: string };

beforeAll(async () => {
  ownerId = (await prisma.adminUser.create({ data: { name: `${tag} OWNER`, email: `${tag}@example.test`, passwordHash: "x", role: "OWNER" } })).id;
  const s = await getSkuSettings();
  start = { skuPrefix: s.skuPrefix, skuPattern: s.skuPattern };
});

afterAll(async () => {
  await prisma.catalogSetting.update({ where: { id: "singleton" }, data: start });
  await prisma.adminUser.deleteMany({ where: { name: { startsWith: tag } } });
  await prisma.$disconnect();
});

const history = async () => (await listConfigRevisions("catalog-settings", { limit: 10 })).items;

describe("SKU settings history (ERP OS W2)", () => {
  it("records only what changed, and puts a change back as a new change", async () => {
    await updateSkuSettings({ skuPrefix: "HISTA", skuPattern: start.skuPattern }, { adminId: ownerId });
    await updateSkuSettings({ skuPrefix: "HISTB", skuPattern: "{PREFIX}-{SEQ:4}" }, { adminId: ownerId });
    await updateSkuSettings({ skuPrefix: "HISTB", skuPattern: "{PREFIX}-{SEQ:4}" }, { adminId: ownerId }); // same → no row

    const rows = await history();
    expect(rows[0]!.changes).toEqual([
      { field: "skuPrefix", before: "HISTA", after: "HISTB" },
      { field: "skuPattern", before: start.skuPattern, after: "{PREFIX}-{SEQ:4}" },
    ]);
    expect(rows[0]!.adminId).toBe(ownerId);
    expect(rows[1]!.changes).toEqual([{ field: "skuPrefix", before: start.skuPrefix, after: "HISTA" }]);

    const back = await restoreSkuSettingsRevision(rows[0]!.id, ownerId);
    expect(back).toMatchObject({ skuPrefix: "HISTA", skuPattern: start.skuPattern });
    expect((await history())[0]!.restoredFromId).toBe(rows[0]!.id);
  });

  it("a change from another scope is not found", async () => {
    const other = await prisma.configRevision.create({ data: { scope: "sms-settings", entityId: "singleton", changes: [], adminId: ownerId } });
    await expect(restoreSkuSettingsRevision(other.id, ownerId)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("over HTTP: owner saves, reads the history and puts the change back", async () => {
    const agent = await asOwner();
    const saved = await agent.put("/api/catalog/sku-settings", { skuPrefix: "HTTPX", skuPattern: "{PREFIX}-{SEQ:3}" });
    expect(saved.status).toBe(200);
    const list = await agent.get("/api/catalog/sku-settings/history?limit=3");
    expect(list.status).toBe(200);
    const row = list.body.items[0];
    expect(row.changes.find((c: { field: string }) => c.field === "skuPrefix").after).toBe("HTTPX");
    expect(row.adminId).toBeTruthy();
    const restored = await agent.post(`/api/catalog/sku-settings/history/${row.id}/restore`, {});
    expect(restored.status).toBe(200);
    expect(restored.body.settings.skuPrefix).not.toBe("HTTPX");
  });
});
