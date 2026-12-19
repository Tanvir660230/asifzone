import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PERMISSIONS } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, ownerId, placeOrder, purgeFinanceTables, stockOf } from "../../test-fixtures";
import { getFinanceContext } from "../finance/finance-context";
import type { FinanceActor } from "../finance/finance-audit";
import { ensureManufacturingSetup } from "./manufacturing-setup.service";
import { approveProductionOrder, createProductionOrder, deleteDraftProductionOrder, getProductionOrder } from "./production-orders.service";
import { makeForOrderItem, openDemands, orderMakeStatus, releaseDemand, runDemands } from "./production-demands.service";

// ERP OS W5 P4: made to order — a customer's order line tied to the run that makes it. Planning only: stock and the
// order itself are untouched.

let OWNER: FinanceActor;
const SEE = { canSeeCost: true };
let product: Awaited<ReturnType<typeof createStockedProduct>>;
let order: { id: string; items: Array<{ id: string; variantId: string; quantity: number }> };

beforeAll(async () => {
  await purgeFinanceTables();
  const owner = await ownerId();
  OWNER = { type: "ADMIN", adminId: owner, label: "owner@test", permissions: [...PERMISSIONS] };
  await getFinanceContext();
  await ensureManufacturingSetup(OWNER);
  product = await createStockedProduct({ stocks: [10, 10], basePrice: 1800 });
  const placed = await placeOrder([{ variantId: product.variants[0]!.id, quantity: 2 }, { variantId: product.variants[1]!.id, quantity: 3 }]);
  order = { id: placed.id, items: await prisma.orderItem.findMany({ where: { orderId: placed.id }, select: { id: true, variantId: true, quantity: true } }) };
}, 60_000);

afterAll(async () => {
  await purgeFinanceTables();
  await cleanupFixtures();
});

const line = (variantIndex: number) => order.items.find((i) => i.variantId === product.variants[variantIndex]!.id)!;

describe("made to order", () => {
  it("each line of a clothing product can be made; nothing is being made yet", async () => {
    const s = await orderMakeStatus(order.id);
    expect(s.lines).toHaveLength(2);
    expect(s.lines.every((l) => l.producible && l.demand === null)).toBe(true);
  });

  it("with no run to join, Make it starts a draft run for the line's pieces — stock untouched", async () => {
    const stock = await stockOf(line(0).variantId);
    const made = await makeForOrderItem(order.id, line(0).id, {}, OWNER);
    const run = await getProductionOrder(made.productionOrderId, SEE);
    expect(run.status).toBe("DRAFT");
    expect(run.plannedUnits).toBe(2);
    expect(await stockOf(line(0).variantId)).toBe(stock);
    await expect(makeForOrderItem(order.id, line(0).id, {}, OWNER)).rejects.toMatchObject({ statusCode: 409, details: { code: "ALREADY_BEING_MADE" } });
    // a draft customers wait for keeps that history
    await expect(deleteDraftProductionOrder(made.productionOrderId, OWNER)).rejects.toMatchObject({ statusCode: 409, details: { code: "MO_HAS_ORDERS" } });
  });

  it("joining a draft run grows it by the order's pieces", async () => {
    const s = await orderMakeStatus(order.id);
    const draft = s.lines.find((l) => l.orderItemId === line(1).id)!.openRuns[0]!;
    await makeForOrderItem(order.id, line(1).id, { productionOrderId: draft.id }, OWNER);
    const run = await getProductionOrder(draft.id, SEE);
    expect(run.plannedUnits).toBe(5);
    const waiting = await runDemands(draft.id);
    expect(waiting.demands.map((d) => d.quantity).sort()).toEqual([2, 3]);
    expect(waiting.demands.every((d) => d.order && !d.ready)).toBe(true);
  });

  it("Production home lists every order line waiting on a run, with the run and the customer", async () => {
    const all = await openDemands();
    const mine = all.demands.filter((d) => d.order.id === order.id);
    expect(mine.map((d) => d.quantity).sort()).toEqual([2, 3]);
    expect(mine.every((d) => !d.ready && d.run.number.startsWith("MO") && d.run.status === "DRAFT" && d.product)).toBe(true);
    expect(all.ready).toBe(0);
  });

  it("an approved run only gives pieces it plans and nobody has taken", async () => {
    const extra = await placeOrder([{ variantId: product.variants[0]!.id, quantity: 4 }]);
    const extraItem = await prisma.orderItem.findFirstOrThrow({ where: { orderId: extra.id } });
    const approved = await createProductionOrder({ productId: product.product.id, lines: [{ variantId: product.variants[0]!.id, plannedQty: 3 }] }, OWNER, SEE);
    await approveProductionOrder(approved.id, OWNER, SEE);
    await expect(makeForOrderItem(extra.id, extraItem.id, { productionOrderId: approved.id }, OWNER)).rejects.toMatchObject({ statusCode: 409, details: { code: "NOT_ENOUGH_PLANNED" } });
  });

  it("releasing frees the line, keeps the history, and the line can be made again", async () => {
    const before = await orderMakeStatus(order.id);
    const d = before.lines.find((l) => l.orderItemId === line(0).id)!.demand!;
    await releaseDemand(d.id, "customer changed size", OWNER);
    expect((await orderMakeStatus(order.id)).lines.find((l) => l.orderItemId === line(0).id)!.demand).toBeNull();
    expect(await prisma.productionDemand.count({ where: { orderItemId: line(0).id } })).toBe(1);
    expect((await openDemands()).demands.filter((x) => x.order.id === order.id)).toHaveLength(1);
    await expect(prisma.productionDemand.delete({ where: { id: d.id } })).rejects.toThrow();
    await expect(releaseDemand(d.id, "again", OWNER)).rejects.toMatchObject({ statusCode: 404 });
  });
});
