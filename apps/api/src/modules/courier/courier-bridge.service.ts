/**
 * Courier bridge (docs/COURIER_BRIDGE.md) — keeps what Steadfast pushes about returns, cancel requests and panel edits, and
 * closes a "tell the courier" flag by itself once the panel shows the change. Facts and timeline lines only: an order's
 * status, money and stock are never changed here (the status API, door collection and the return scan own those).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { captureError } from "../../lib/observability/error-capture";
import {
  cancelRequestOf,
  consignmentUpdateOf,
  expectationAfter,
  returnListOf,
  returnStatusOf,
  type ConsignmentUpdate,
  type CourierExpectation,
  type ExpectationPart,
} from "./courier-signals";

/** Push kinds this module reads. */
export const BRIDGE_NOTIFICATION_TYPES = ["return_list_accepted", "return_status", "cancel_request", "consignment_update"] as const;

const PART_LABEL: Record<ExpectationPart, string> = { cod: "cash on delivery", phone: "phone", address: "address", name: "name", note: "note" };
const FIELD_LABEL: Record<string, string> = { cus_address: "address", cus_phone: "phone", cus_name: "name", note: "note", policestation_id: "police station", invoice: "invoice" };

/** A return list Steadfast accepted: one handover row (once per list) with its parcels matched to our orders. */
export async function recordReturnHandover(payload: unknown, fallbackKey: string, receivedAt: Date = new Date()): Promise<string | null> {
  const list = returnListOf(payload);
  if (!list || list.parcels.length === 0) return null;
  const eventKey = list.eventKey ?? `log:${fallbackKey}`;
  const existing = await prisma.courierReturnHandover.findUnique({ where: { eventKey }, select: { id: true } });
  if (existing) return existing.id;
  const orders = await prisma.order.findMany({
    where: { courierConsignmentId: { in: list.parcels.map((p) => p.consignmentId) } },
    select: { id: true, courierConsignmentId: true },
  });
  const orderOf = new Map(orders.map((o) => [o.courierConsignmentId!, o.id]));
  try {
    const created = await prisma.courierReturnHandover.create({
      data: {
        eventKey,
        acceptedAt: list.acceptedAt ?? receivedAt,
        itemCount: list.itemCount,
        parcels: { create: list.parcels.map((p) => ({ ...p, orderId: orderOf.get(p.consignmentId) ?? null })) },
      },
      select: { id: true },
    });
    return created.id;
  } catch (err) {
    // Two deliveries of the same list at once: the other one wrote it.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return (await prisma.courierReturnHandover.findUnique({ where: { eventKey }, select: { id: true } }))?.id ?? null;
    throw err;
  }
}

export async function recordReturnStatus(orderId: string, payload: unknown, receivedAt: Date = new Date()): Promise<boolean> {
  const s = returnStatusOf(payload);
  if (!s) return false;
  const at = s.at ?? receivedAt;
  // Only a newer word moves it (pushes can arrive out of order, and the backfill replays old ones).
  const { count } = await prisma.order.updateMany({
    where: { id: orderId, OR: [{ courierReturnStatusAt: null }, { courierReturnStatusAt: { lte: at } }] },
    data: { courierReturnStatus: s.status, courierReturnStatusAt: at },
  });
  return count === 1;
}

export async function recordCancelRequest(orderId: string, payload: unknown, receivedAt: Date = new Date()): Promise<boolean> {
  const c = cancelRequestOf(payload);
  if (!c) return false;
  const at = c.at ?? receivedAt;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { status: true, courierCancelRequestId: true, courierCancelVerify: true, courierCancelRequestAt: true } });
    if (!order) return false;
    if (order.courierCancelRequestAt && at < order.courierCancelRequestAt) return false;
    const sameRequest = c.id !== null && order.courierCancelRequestId === c.id;
    if (sameRequest && order.courierCancelVerify === c.verify) return false;
    await tx.order.update({
      where: { id: orderId },
      data: {
        courierCancelRequestId: c.id,
        courierCancelReasonId: c.reasonId,
        courierCancelNote: c.note,
        courierCancelVerify: c.verify,
        courierCancelRequestAt: at,
        // One timeline line per request (an approval of the same request updates the facts quietly).
        ...(sameRequest
          ? {}
          : { statusHistory: { create: { status: order.status, note: `Steadfast: the courier asked to cancel this parcel${c.note ? ` — "${c.note}"` : ""}` } } }),
      },
    });
    return true;
  });
}

/** A parcel edited in the Steadfast panel (or by Steadfast): a timeline line for details other than the COD (cod-fact.ts
 * keeps that one), then the "tell the courier" flag loses each part the edit satisfies — and goes once none is left. */
export async function applyConsignmentUpdate(orderId: string, payload: unknown): Promise<{ met: ExpectationPart[]; cleared: boolean }> {
  const update = consignmentUpdateOf(payload);
  if (!update) return { met: [], cleared: false };
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { status: true, courierUpdateNeeded: true, courierUpdateExpect: true } });
    if (!order) return { met: [], cleared: false };
    const lines: string[] = [];
    const fields = update.changed.filter((c) => c !== "cod_amount" && FIELD_LABEL[c]);
    if (fields.length) lines.push(`Steadfast: ${fields.map((f) => describeField(f, update)).join(", ")} changed on the parcel`);

    let met: ExpectationPart[] = [];
    let cleared = false;
    let expectData: Prisma.OrderUpdateInput = {};
    const expectation = asExpectation(order.courierUpdateExpect);
    if (order.courierUpdateNeeded && expectation) {
      const r = expectationAfter(expectation, update);
      met = r.met;
      if (met.length) {
        if (r.remaining) {
          expectData = { courierUpdateExpect: r.remaining as unknown as Prisma.InputJsonValue };
          lines.push(`Steadfast shows the new ${met.map((m) => PART_LABEL[m]).join(" and ")} — still to change: ${remainingLabel(r.remaining)}`);
        } else {
          cleared = true;
          expectData = { courierUpdateNeeded: false, courierUpdateExpect: Prisma.DbNull };
          lines.push(`Courier told — Steadfast now shows the new ${met.map((m) => PART_LABEL[m]).join(" and ")}`);
        }
      }
    }
    if (!lines.length && !met.length) return { met, cleared };
    await tx.order.update({
      where: { id: orderId },
      data: { ...expectData, statusHistory: { create: lines.map((note) => ({ status: order.status, note })) } },
    });
    return { met, cleared };
  });
}

function describeField(field: string, update: ConsignmentUpdate): string {
  const v = update.values[field];
  const label = FIELD_LABEL[field]!;
  if ((field === "cus_phone" || field === "cus_name") && (typeof v === "string" || typeof v === "number")) return `${label} (now ${String(v).slice(0, 80)})`;
  return label;
}

function remainingLabel(e: CourierExpectation) {
  return (["cod", "phone", "address", "name", "note"] as const)
    .filter((k) => e[k] !== undefined)
    .map((k) => PART_LABEL[k])
    .join(", ");
}

export function asExpectation(v: unknown): CourierExpectation | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.at !== "string") return null;
  const e: CourierExpectation = { at: o.at };
  if (typeof o.cod === "number") e.cod = o.cod;
  if (typeof o.phone === "string") e.phone = o.phone;
  if (o.address === true) e.address = true;
  if (o.name === true) e.name = true;
  if (o.note === true) e.note = true;
  if (o.manual === true) e.manual = true;
  return e;
}

/** Merges a new ask into what the panel must still show (a second change before the first was made keeps both). */
export function mergeExpectation(current: unknown, add: Omit<CourierExpectation, "at">, now: Date = new Date()): CourierExpectation {
  const before = asExpectation(current);
  return { ...(before ?? {}), ...add, at: before?.at ?? now.toISOString() };
}

/** Called by handleSteadfastWebhook for the pushes this module reads. Never throws: a failure here must not lose the status. */
export async function applyBridgeSignals(notificationType: string, payload: unknown, ctx: { orderId: string | null; logKey: string; receivedAt?: Date }) {
  try {
    if (notificationType === "return_list_accepted") {
      await recordReturnHandover(payload, ctx.logKey, ctx.receivedAt);
      return;
    }
    if (!ctx.orderId) return;
    if (notificationType === "return_status") await recordReturnStatus(ctx.orderId, payload, ctx.receivedAt);
    else if (notificationType === "cancel_request") await recordCancelRequest(ctx.orderId, payload, ctx.receivedAt);
    else if (notificationType === "consignment_update") await applyConsignmentUpdate(ctx.orderId, payload);
  } catch (err) {
    captureError(err, { msg: `[courier-bridge] could not keep a ${notificationType} push:` });
  }
}

/** Replays the logged pushes of these kinds from before this module existed (or that failed), oldest first. Idempotent:
 * handovers are keyed, statuses only move forward, a cancel request is written once and a satisfied part can't be met twice.
 * Timeline lines for old panel edits are not replayed (they would arrive weeks late) — only the flags they satisfy. */
export async function backfillBridgeSignals(opts: { days?: number; limit?: number } = {}): Promise<{ handovers: number; returnStatuses: number; cancelRequests: number }> {
  const since = new Date(Date.now() - (opts.days ?? 45) * 86_400_000);
  const events = await prisma.courierWebhookEvent.findMany({
    where: { receivedAt: { gte: since }, notificationType: { in: ["return_list_accepted", "return_status", "cancel_request"] } },
    orderBy: { receivedAt: "asc" },
    take: opts.limit ?? 5000,
    select: { id: true, notificationType: true, consignmentId: true, orderId: true, payload: true, receivedAt: true },
  });
  const orderIds = new Map<string, string>();
  const missing = [...new Set(events.filter((e) => !e.orderId && e.consignmentId).map((e) => e.consignmentId!))];
  if (missing.length) {
    for (const o of await prisma.order.findMany({ where: { courierConsignmentId: { in: missing } }, select: { id: true, courierConsignmentId: true } })) orderIds.set(o.courierConsignmentId!, o.id);
  }
  let handovers = 0;
  let returnStatuses = 0;
  let cancelRequests = 0;
  for (const e of events) {
    try {
      if (e.notificationType === "return_list_accepted") {
        const before = await prisma.courierReturnHandover.count();
        await recordReturnHandover(e.payload, e.id, e.receivedAt);
        if ((await prisma.courierReturnHandover.count()) > before) handovers++;
        continue;
      }
      const orderId = e.orderId ?? (e.consignmentId ? orderIds.get(e.consignmentId) : undefined);
      if (!orderId) continue;
      if (e.notificationType === "return_status" && (await recordReturnStatus(orderId, e.payload, e.receivedAt))) returnStatuses++;
      if (e.notificationType === "cancel_request" && (await recordCancelRequest(orderId, e.payload, e.receivedAt))) cancelRequests++;
    } catch (err) {
      captureError(err, { msg: "[courier-bridge] backfill skipped an event:" });
    }
  }
  return { handovers, returnStatuses, cancelRequests };
}

