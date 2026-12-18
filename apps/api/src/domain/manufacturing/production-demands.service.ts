/**
 * ERP OS W5 P4 — made to order (docs/modules/manufacturing/REQUIREMENTS.md): a customer's order line is tied to the
 * production run that makes it — an open run of the same product, or a new draft run. The order shows "Being made" and
 * then "ready to pack" once the run has delivered enough accepted pieces; the run shows which orders wait for it.
 *
 * Planning and visibility only. Stock reservation, packing and courier booking are unchanged (nothing is booked or sent
 * automatically); pieces enter stock at delivery with QC, as for any run.
 */
import { PRE_SHIPMENT_STATUSES, type OrderStatus } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { recordFinanceAudit, type FinanceActor } from "../finance/finance-audit";
import { getFinanceContext } from "../finance/finance-context";
import { financeError } from "../finance/finance-values";
import { financeTransaction } from "../finance/finance-tx";
import { createProductionOrder, moNumber, updateProductionOrder } from "./production-orders.service";

/** Runs an order line can join: still being planned or made. */
const JOINABLE = ["DRAFT", "APPROVED", "IN_PRODUCTION", "PARTIALLY_RECEIVED"] as const;
const PRODUCT_SELECT = { id: true, kind: true, fillToOrder: true, trackInventory: true, deletedAt: true } as const;

async function loadItem(orderId: string, orderItemId: string) {
  const item = await prisma.orderItem.findFirst({
    where: { id: orderItemId, orderId },
    select: {
      id: true, quantity: true, variantId: true, productNameSnapshot: true,
      order: { select: { id: true, orderNumber: true, status: true } },
    },
  });
  if (!item) throw financeError(404, "ORDER_ITEM_NOT_FOUND", "Order line not found");
  const variant = await prisma.productVariant.findUnique({ where: { id: item.variantId }, select: { id: true, product: { select: PRODUCT_SELECT } } });
  return { ...item, variant };
}

function producible(p: { kind: string; fillToOrder: boolean; trackInventory: boolean; deletedAt: Date | null } | null | undefined) {
  return Boolean(p && p.kind === "FINISHED" && !p.fillToOrder && p.trackInventory && !p.deletedAt);
}

/** Ties an order line to a run: `productionOrderId` joins that run, otherwise a new draft run is started for it. */
export async function makeForOrderItem(orderId: string, orderItemId: string, input: { productionOrderId?: string | null }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const item = await loadItem(orderId, orderItemId);
  if (!PRE_SHIPMENT_STATUSES.includes(item.order.status as OrderStatus)) throw financeError(409, "ORDER_NOT_OPEN", "Only an order that hasn't been sent can be made to order");
  if (!producible(item.variant?.product)) throw financeError(409, "NOT_PRODUCIBLE", "This product isn't made in production runs");
  if (await prisma.productionDemand.findFirst({ where: { orderItemId, releasedAt: null }, select: { id: true } })) {
    throw financeError(409, "ALREADY_BEING_MADE", "This line is already being made");
  }
  const productId = item.variant!.product.id;
  const qty = item.quantity;

  let runId: string;
  if (input.productionOrderId) {
    const run = await prisma.productionOrder.findFirst({
      where: { id: input.productionOrderId, businessId: business.id },
      select: { id: true, status: true, productId: true, lines: { select: { variantId: true, plannedQty: true } } },
    });
    if (!run) throw financeError(404, "PRODUCTION_ORDER_NOT_FOUND", "Production run not found");
    if (run.productId !== productId) throw financeError(409, "WRONG_PRODUCT", "That run makes a different product");
    if (!(JOINABLE as readonly string[]).includes(run.status)) throw financeError(409, "RUN_NOT_OPEN", "That run is no longer being made");
    if (run.status === "DRAFT") {
      // A draft grows by the order's pieces.
      const lines = run.lines.map((l) => ({ variantId: l.variantId, plannedQty: l.plannedQty + (l.variantId === item.variantId ? qty : 0) }));
      if (!lines.some((l) => l.variantId === item.variantId)) lines.push({ variantId: item.variantId, plannedQty: qty });
      await updateProductionOrder(run.id, { lines }, actor, { canSeeCost: false });
    } else {
      // An approved plan is fixed: the order takes pieces it already plans and no other order has taken.
      const planned = run.lines.find((l) => l.variantId === item.variantId)?.plannedQty ?? 0;
      const taken = await prisma.productionDemand.aggregate({ where: { productionOrderId: run.id, variantId: item.variantId, releasedAt: null }, _sum: { quantity: true } });
      const free = planned - (taken._sum.quantity ?? 0);
      if (free < qty) throw financeError(409, "NOT_ENOUGH_PLANNED", free > 0 ? `That run has only ${free} of this size free` : "That run doesn't plan this size, or every piece is taken");
    }
    runId = run.id;
  } else {
    const bom = await prisma.billOfMaterials.findFirst({ where: { productId, status: "APPROVED" }, select: { id: true } });
    const created = await createProductionOrder(
      { productId, bomId: bom?.id ?? null, lines: [{ variantId: item.variantId, plannedQty: qty }], notes: `Made to order for ${item.order.orderNumber}` },
      actor,
      { canSeeCost: false },
    );
    runId = created.id;
  }

  return financeTransaction(async (tx) => {
    const row = await tx.productionDemand.create({
      data: { productionOrderId: runId, orderId, orderItemId, variantId: item.variantId, quantity: qty, actorLabel: actor.label.slice(0, 120), createdByAdminId: actor.type === "ADMIN" ? actor.adminId : null },
    });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "production_demand.create", entityType: "ProductionOrder", entityId: runId, after: row });
    return { demandId: row.id, productionOrderId: runId };
  });
}

/** The order no longer needs the pieces (cancelled, changed, sent from stock). The run keeps its plan. */
export async function releaseDemand(id: string, reason: string, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  return financeTransaction(async (tx) => {
    const before = await tx.productionDemand.findFirst({ where: { id, releasedAt: null, productionOrder: { businessId: business.id } } });
    if (!before) throw financeError(404, "DEMAND_NOT_FOUND", "Nothing to release");
    const after = await tx.productionDemand.update({ where: { id }, data: { releasedAt: new Date(), releasedReason: reason } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "production_demand.release", entityType: "ProductionOrder", entityId: before.productionOrderId, before, after });
    return after;
  });
}

type LiveDemand = { id: string; productionOrderId: string; variantId: string; quantity: number; createdAt: Date };

/** Each demand is ready once the run has accepted enough pieces of its size for it and every earlier demand (first come). */
async function readiness(demands: LiveDemand[]) {
  const runIds = [...new Set(demands.map((d) => d.productionOrderId))];
  if (!runIds.length) return new Map<string, boolean>();
  const [lines, all] = await Promise.all([
    prisma.productionOrderLine.findMany({ where: { productionOrderId: { in: runIds } }, select: { productionOrderId: true, variantId: true, acceptedQty: true } }),
    prisma.productionDemand.findMany({ where: { productionOrderId: { in: runIds }, releasedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, productionOrderId: true, variantId: true, quantity: true } }),
  ]);
  const accepted = new Map(lines.map((l) => [`${l.productionOrderId}:${l.variantId}`, l.acceptedQty]));
  const used = new Map<string, number>();
  const ready = new Map<string, boolean>();
  for (const d of all) {
    const key = `${d.productionOrderId}:${d.variantId}`;
    const upTo = (used.get(key) ?? 0) + d.quantity;
    used.set(key, upTo);
    ready.set(d.id, (accepted.get(key) ?? 0) >= upTo);
  }
  return ready;
}

/** The order page: per line, whether it can be made, the run making it, and the open runs it could join. */
export async function orderMakeStatus(orderId: string) {
  const { business } = await getFinanceContext();
  const items = await prisma.orderItem.findMany({
    where: { orderId },
    select: { id: true, quantity: true, variantId: true },
  });
  const variants = await prisma.productVariant.findMany({ where: { id: { in: items.map((i) => i.variantId) } }, select: { id: true, product: { select: PRODUCT_SELECT } } });
  const productOf = new Map(variants.map((v) => [v.id, v.product]));
  const demands = await prisma.productionDemand.findMany({
    where: { orderId, releasedAt: null },
    select: { id: true, orderItemId: true, productionOrderId: true, variantId: true, quantity: true, createdAt: true, productionOrder: { select: { number: true, status: true } } },
  });
  const ready = await readiness(demands);
  const productIds = [...new Set(items.filter((i) => producible(productOf.get(i.variantId))).map((i) => productOf.get(i.variantId)!.id))];
  const runs = productIds.length
    ? await prisma.productionOrder.findMany({
        where: { businessId: business.id, productId: { in: productIds }, status: { in: [...JOINABLE] } },
        orderBy: { orderDate: "desc" },
        take: 50,
        select: { id: true, number: true, status: true, productId: true, producer: { select: { displayName: true } } },
      })
    : [];
  const byItem = new Map(demands.map((d) => [d.orderItemId, d]));
  return {
    lines: items.map((i) => {
      const d = byItem.get(i.id);
      return {
        orderItemId: i.id,
        producible: producible(productOf.get(i.variantId)),
        demand: d ? { id: d.id, productionOrderId: d.productionOrderId, number: moNumber(d.productionOrder.number), status: d.productionOrder.status, ready: ready.get(d.id) ?? false } : null,
        openRuns: runs.filter((r) => r.productId === productOf.get(i.variantId)?.id).map((r) => ({ id: r.id, number: moNumber(r.number), status: r.status, producer: r.producer?.displayName ?? null })),
      };
    }),
  };
}

/** The run page: the orders waiting for its pieces. */
export async function runDemands(productionOrderId: string) {
  const { business } = await getFinanceContext();
  const run = await prisma.productionOrder.findFirst({ where: { id: productionOrderId, businessId: business.id }, select: { id: true } });
  if (!run) throw financeError(404, "PRODUCTION_ORDER_NOT_FOUND", "Production run not found");
  const demands = await prisma.productionDemand.findMany({ where: { productionOrderId, releasedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, orderId: true, orderItemId: true, variantId: true, quantity: true, createdAt: true, productionOrderId: true } });
  const [ready, items] = await Promise.all([
    readiness(demands),
    prisma.orderItem.findMany({ where: { id: { in: demands.map((d) => d.orderItemId) } }, select: { id: true, productNameSnapshot: true, sizeSnapshot: true, colorSnapshot: true, order: { select: { id: true, orderNumber: true, customerName: true, status: true } } } }),
  ]);
  const itemOf = new Map(items.map((i) => [i.id, i]));
  return {
    demands: demands.map((d) => {
      const i = itemOf.get(d.orderItemId);
      return {
        id: d.id, quantity: d.quantity, ready: ready.get(d.id) ?? false, createdAt: d.createdAt.toISOString(),
        order: i ? { id: i.order.id, number: i.order.orderNumber, customerName: i.order.customerName, status: i.order.status } : null,
        label: i ? [i.sizeSnapshot, i.colorSnapshot].filter((x) => x && x !== "Default").join(" · ") : "",
      };
    }),
  };
}

/** Production home › Made to order: every order line still waiting on a run, across all runs, oldest first. Only orders
 * not yet shipped (a shipped or cancelled order no longer waits); ready ones first so they get packed. */
export async function openDemands() {
  const { business } = await getFinanceContext();
  const demands = await prisma.productionDemand.findMany({
    where: { releasedAt: null, productionOrder: { businessId: business.id } },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, orderId: true, orderItemId: true, variantId: true, quantity: true, createdAt: true, productionOrderId: true, productionOrder: { select: { number: true, status: true, producer: { select: { displayName: true } } } } },
  });
  const [ready, items] = await Promise.all([
    readiness(demands),
    prisma.orderItem.findMany({ where: { id: { in: demands.map((d) => d.orderItemId) } }, select: { id: true, productNameSnapshot: true, sizeSnapshot: true, colorSnapshot: true, order: { select: { id: true, orderNumber: true, customerName: true, status: true } } } }),
  ]);
  const itemOf = new Map(items.map((i) => [i.id, i]));
  const waiting = new Set<string>(PRE_SHIPMENT_STATUSES as readonly string[]);
  const rows = demands
    .map((d) => {
      const i = itemOf.get(d.orderItemId);
      if (!i || !waiting.has(i.order.status)) return null;
      return {
        id: d.id, quantity: d.quantity, ready: ready.get(d.id) ?? false, createdAt: d.createdAt.toISOString(),
        order: { id: i.order.id, number: i.order.orderNumber, customerName: i.order.customerName, status: i.order.status as OrderStatus },
        product: i.productNameSnapshot,
        label: [i.sizeSnapshot, i.colorSnapshot].filter((x) => x && x !== "Default").join(" · "),
        run: { id: d.productionOrderId, number: moNumber(d.productionOrder.number), status: d.productionOrder.status, producer: d.productionOrder.producer?.displayName ?? null },
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  rows.sort((a, b) => Number(b.ready) - Number(a.ready));
  return { demands: rows, ready: rows.filter((r) => r.ready).length };
}
