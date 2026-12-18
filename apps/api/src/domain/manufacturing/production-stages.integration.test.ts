import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PERMISSIONS } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, ownerId, purgeFinanceTables } from "../../test-fixtures";
import { getFinanceContext } from "../finance/finance-context";
import type { FinanceActor } from "../finance/finance-audit";
import { ensureManufacturingSetup, manufacturingStatus } from "./manufacturing-setup.service";
import { approveProductionOrder, createProductionOrder } from "./production-orders.service";
import { createStage, listStages, moveToStage, stageProgress, updateStage } from "./production-stages.service";

// ERP OS W5 P2: Cutting → Sewing → Finishing. Stages are configurable; moves are append-only progress that never touches
// stock or the books, and a stage can't hold more pieces than the stage before it let through.

let OWNER: FinanceActor;
const SEE = { canSeeCost: true };
let moId = "";
let stageIds: string[] = [];

beforeAll(async () => {
  await purgeFinanceTables();
  const owner = await ownerId();
  OWNER = { type: "ADMIN", adminId: owner, label: "owner@test", permissions: [...PERMISSIONS] };
  await getFinanceContext();
  await ensureManufacturingSetup(OWNER);
  const p = await createStockedProduct({ stocks: [0, 0], basePrice: 1500 });
  const mo = await createProductionOrder({ productId: p.product.id, lines: [{ variantId: p.variants[0]!.id, plannedQty: 30 }, { variantId: p.variants[1]!.id, plannedQty: 20 }] }, OWNER, SEE);
  moId = mo.id;
}, 60_000);

afterAll(async () => {
  await purgeFinanceTables();
  await cleanupFixtures();
});

describe("production stages", () => {
  it("set-up adds Cutting, Sewing and Finishing once; status counts them", async () => {
    const { stages } = await listStages(true);
    expect(stages.map((s) => s.name)).toEqual(["Cutting", "Sewing", "Finishing"]);
    stageIds = stages.map((s) => s.id);
    expect((await ensureManufacturingSetup(OWNER)).changes.filter((c) => c.startsWith("stage"))).toEqual([]);
    expect((await manufacturingStatus()).stages).toBe(3);
  });

  it("a draft run can't record progress", async () => {
    await expect(moveToStage(moId, { stageId: stageIds[0]!, quantity: 5 }, OWNER)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("pieces move stage by stage, each stage holding what reached it minus what moved on", async () => {
    await approveProductionOrder(moId, OWNER, SEE);
    const stockBefore = await prisma.productVariant.aggregate({ _sum: { stock: true } });
    await moveToStage(moId, { stageId: stageIds[0]!, quantity: 50, note: "all cut" }, OWNER);
    const p = await moveToStage(moId, { stageId: stageIds[1]!, quantity: 20 }, OWNER);
    expect(p.notStarted).toBe(0);
    expect(p.stages.map((s) => [s.name, s.reached, s.atStage])).toEqual([["Cutting", 50, 30], ["Sewing", 20, 20], ["Finishing", 0, 0]]);
    expect(p.moves[0]).toMatchObject({ stageName: "Sewing", quantity: 20 });
    // progress only: stock is untouched
    expect((await prisma.productVariant.aggregate({ _sum: { stock: true } }))._sum.stock).toBe(stockBefore._sum.stock);
  });

  it("refuses more than the stage before let through, and corrections below what already moved on", async () => {
    await expect(moveToStage(moId, { stageId: stageIds[0]!, quantity: 1 }, OWNER)).rejects.toMatchObject({ statusCode: 409, details: { code: "STAGE_MORE_THAN_AVAILABLE" } });
    await expect(moveToStage(moId, { stageId: stageIds[2]!, quantity: 21 }, OWNER)).rejects.toMatchObject({ statusCode: 409, details: { code: "STAGE_MORE_THAN_AVAILABLE" } });
    await expect(moveToStage(moId, { stageId: stageIds[0]!, quantity: -31 }, OWNER)).rejects.toMatchObject({ statusCode: 409, details: { code: "STAGE_BELOW_NEXT" } });
    const fixed = await moveToStage(moId, { stageId: stageIds[1]!, quantity: -2, note: "counted wrong" }, OWNER);
    expect(fixed.stages[1]).toMatchObject({ reached: 18, atStage: 18 });
  });

  it("moves are append-only and stages are never deleted", async () => {
    const move = await prisma.productionStageMove.findFirstOrThrow({ where: { productionOrderId: moId } });
    await expect(prisma.productionStageMove.update({ where: { id: move.id }, data: { quantity: 1 } })).rejects.toThrow();
    await expect(prisma.productionStageMove.delete({ where: { id: move.id } })).rejects.toThrow();
    await expect(prisma.productionStage.delete({ where: { id: stageIds[2]! } })).rejects.toThrow();
  });

  it("stages are configurable: rename, add, and a switched-off stage stays visible while it holds pieces", async () => {
    await updateStage(stageIds[2]!, { name: "Ironing & finishing" }, OWNER);
    const packing = await createStage({ name: "Packing" }, OWNER);
    expect((await listStages(true)).stages.map((s) => s.name)).toEqual(["Cutting", "Sewing", "Ironing & finishing", "Packing"]);
    await updateStage(stageIds[1]!, { isActive: false }, OWNER);
    const p = await stageProgress(moId);
    expect(p.stages.map((s) => s.name)).toEqual(["Cutting", "Sewing", "Ironing & finishing", "Packing"]);
    await expect(moveToStage(moId, { stageId: stageIds[1]!, quantity: 1 }, OWNER)).rejects.toMatchObject({ statusCode: 404 });
    await updateStage(stageIds[1]!, { isActive: true }, OWNER);
    await updateStage(packing.id, { isActive: false }, OWNER);
    expect((await stageProgress(moId)).stages.map((s) => s.name)).toEqual(["Cutting", "Sewing", "Ironing & finishing"]);
  });

  it("every move is in the finance audit trail", async () => {
    expect(await prisma.financeAuditEntry.count({ where: { action: "production_stage.move", entityId: moId } })).toBe(3);
  });
});
