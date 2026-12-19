import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { updateSettings } from "../settings/settings.service";
import { storeCapabilities } from "./store-capabilities.service";

// ERP OS W1b: the owner can turn Production on before the store has any production data. The switch only adds — data
// still shows Production on its own, and turning the switch off never hides a store that has production records.

let original = false;
const startedAt = new Date();

async function hasProductionData(): Promise<boolean> {
  const [material, fillToOrder, recipe, run] = await Promise.all([
    prisma.product.count({ where: { kind: "MATERIAL", deletedAt: null } }),
    prisma.product.count({ where: { fillToOrder: true, deletedAt: null } }),
    prisma.billOfMaterials.count(),
    prisma.productionOrder.count(),
  ]);
  return material + fillToOrder + recipe + run > 0;
}

beforeAll(async () => {
  const row = await prisma.storeSetting.findUnique({ where: { id: "singleton" }, select: { productionEnabled: true } });
  original = row?.productionEnabled ?? false;
  await updateSettings({ productionEnabled: false }, { adminId: null });
});

afterAll(async () => {
  await updateSettings({ productionEnabled: original }, { adminId: null });
  await prisma.configRevision.deleteMany({ where: { scope: "store-settings", createdAt: { gte: startedAt } } });
});

describe("store capabilities: the Production switch", () => {
  it("turning it on shows Production, and the change is in the settings history", async () => {
    await updateSettings({ productionEnabled: true }, { adminId: null });
    expect((await storeCapabilities()).production).toBe(true);

    const revision = await prisma.configRevision.findFirst({
      where: { scope: "store-settings", createdAt: { gte: startedAt } },
      orderBy: { createdAt: "desc" },
    });
    expect(revision?.changes).toEqual([{ field: "productionEnabled", before: false, after: true }]);
  });

  it("turning it off falls back to the store's own data — never hiding a store that has production records", async () => {
    await updateSettings({ productionEnabled: false }, { adminId: null });
    expect((await storeCapabilities()).production).toBe(await hasProductionData());
  });
});
