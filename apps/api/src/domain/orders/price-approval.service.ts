/**
 * ERP OS W4 — price-cut approval (docs/modules/approvals/ARCHITECTURE.md).
 *
 * The owner sets a limit (percent of the items subtotal and/or an amount) in an owner-only policy row. A staff member
 * without orders.approve_price_cut who cuts an order's price past it does not change the order: a PriceApproval waits
 * instead. Approving runs the normal Adjust price (same locks: not booked, not paid, not finished), so an approval can
 * never do what Adjust price itself refuses. Both limits empty = off: nothing changes for any store until the owner sets
 * one. Requests are never deleted; a newer request on the same order withdraws the older one.
 */
import type { Prisma } from "@prisma/client";
import { priceCutNeedsApproval, type ApprovalPolicyInput, type PriceCutPolicy } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../config/config-revisions";

const SINGLETON = "singleton";
export const APPROVE_PRICE_CUT = "orders.approve_price_cut";
const POLICY_FIELDS = ["priceCutPercent", "priceCutAmount"] as const;

function policyDto(row: { priceCutPercent: number | null; priceCutAmount: Prisma.Decimal | null } | null): PriceCutPolicy {
  return { priceCutPercent: row?.priceCutPercent ?? null, priceCutAmount: row?.priceCutAmount != null ? Number(row.priceCutAmount) : null };
}

export async function getApprovalPolicy(): Promise<PriceCutPolicy> {
  return policyDto(await prisma.approvalPolicy.findUnique({ where: { id: SINGLETON } }));
}

/** Saves the policy and records the change in the config history (scope "approval-policy"). */
export async function updateApprovalPolicy(input: ApprovalPolicyInput, actor: { adminId: string | null; restoredFromId?: string | null }) {
  return prisma.$transaction(async (tx) => {
    await tx.approvalPolicy.createMany({ data: [{ id: SINGLETON }], skipDuplicates: true });
    const before = await tx.approvalPolicy.findUniqueOrThrow({ where: { id: SINGLETON } });
    const after = await tx.approvalPolicy.update({ where: { id: SINGLETON }, data: { priceCutPercent: input.priceCutPercent, priceCutAmount: input.priceCutAmount } });
    await recordConfigRevision(tx, {
      scope: "approval-policy",
      changes: diffConfig(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, POLICY_FIELDS),
      adminId: actor.adminId,
      restoredFromId: actor.restoredFromId ?? null,
    });
    return policyDto(after);
  });
}

export async function restoreApprovalPolicyRevision(revisionId: string, adminId: string | null) {
  const revision = await getConfigRevision(revisionId);
  if (!revision || revision.scope !== "approval-policy") throw AppError.notFound("Change not found");
  const current = await getApprovalPolicy();
  const back = { ...current, ...Object.fromEntries(revision.changes.map((c) => [c.field, c.before])) } as PriceCutPolicy;
  return updateApprovalPolicy(back, { adminId, restoredFromId: revisionId });
}

/** Whether this admin's price change must wait. Holders of orders.approve_price_cut never wait. */
export async function cutNeedsApproval(input: { requestedAdjustment: number; previousAdjustment: number; subtotal: number; permissions?: readonly string[] }) {
  if (!input.permissions || input.permissions.includes(APPROVE_PRICE_CUT)) return false;
  return priceCutNeedsApproval(input.requestedAdjustment, input.subtotal, await getApprovalPolicy(), input.previousAdjustment);
}

async function adminName(adminId: string | null) {
  if (!adminId) return null;
  return (await prisma.adminUser.findUnique({ where: { id: adminId }, select: { name: true } }))?.name ?? null;
}

/** Files a request for the order (withdrawing any earlier one) and notes it on the order's timeline. The order's price
 * is not touched. */
export async function requestPriceCut(orderId: string, requestedAdjustment: number, note: string | null, adminId: string | null) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, orderNumber: true, status: true, subtotal: true, total: true, priceAdjustment: true } });
  if (!order) throw AppError.notFound("Order not found");
  const name = await adminName(adminId);
  return prisma.$transaction(async (tx) => {
    await tx.priceApproval.updateMany({ where: { orderId, status: "PENDING" }, data: { status: "WITHDRAWN", decidedAt: new Date(), decisionNote: "Replaced by a newer request" } });
    const row = await tx.priceApproval.create({
      data: {
        orderId, orderNumber: order.orderNumber, requestedAdjustment, previousAdjustment: order.priceAdjustment,
        subtotal: order.subtotal, totalBefore: order.total, note, requestedByAdminId: adminId, requestedByName: name,
      },
    });
    await tx.orderStatusHistory.create({
      data: { orderId, status: order.status, note: `Price cut of ${Math.abs(requestedAdjustment)} sent to the owner for OK${note ? ` — ${note}` : ""}`, changedByAdminId: adminId },
    });
    return approvalDto(row);
  });
}

type ApprovalRow = Prisma.PriceApprovalGetPayload<object>;
export function approvalDto(r: ApprovalRow) {
  const requested = Number(r.requestedAdjustment);
  const subtotal = Number(r.subtotal);
  const totalBefore = Number(r.totalBefore);
  const previous = Number(r.previousAdjustment);
  return {
    id: r.id, orderId: r.orderId, orderNumber: r.orderNumber, status: r.status,
    requestedAdjustment: requested, previousAdjustment: previous, subtotal, totalBefore,
    totalAfter: Math.round((totalBefore - previous + requested) * 100) / 100,
    cutPercent: subtotal > 0 ? Math.round((-requested / subtotal) * 1000) / 10 : null,
    note: r.note, requestedBy: r.requestedByName, decidedBy: r.decidedByName,
    decidedAt: r.decidedAt?.toISOString() ?? null, decisionNote: r.decisionNote, createdAt: r.createdAt.toISOString(),
  };
}

export async function listPriceApprovals(status: "PENDING" | "DECIDED") {
  const rows = await prisma.priceApproval.findMany({
    where: status === "PENDING" ? { status: "PENDING" } : { status: { not: "PENDING" } },
    orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" },
    take: 100,
  });
  const orders = await prisma.order.findMany({ where: { id: { in: rows.map((r) => r.orderId) } }, select: { id: true, customerName: true, status: true } });
  const byId = new Map(orders.map((o) => [o.id, o]));
  return {
    items: rows.map((r) => ({ ...approvalDto(r), customerName: byId.get(r.orderId)?.customerName ?? null, orderStatus: byId.get(r.orderId)?.status ?? null })),
    pending: status === "PENDING" ? rows.length : await prisma.priceApproval.count({ where: { status: "PENDING" } }),
  };
}

export async function pendingForOrder(orderId: string) {
  const row = await prisma.priceApproval.findFirst({ where: { orderId, status: "PENDING" }, orderBy: { createdAt: "desc" } });
  return row ? approvalDto(row) : null;
}

/**
 * Approve: applies the requested adjustment through `applyAdjustment` (the normal Adjust price, every lock included); if
 * the order can no longer take it (booked, paid, finished) the request stays pending and the reason is returned as the
 * error. Reject: the order keeps its price. A request decided twice is refused (409 ALREADY_DECIDED).
 */
export async function decidePriceApproval(
  id: string,
  decision: "APPROVE" | "REJECT",
  note: string | null,
  adminId: string,
  applyAdjustment: (orderId: string, adjustment: number, note: string) => Promise<unknown>,
) {
  const row = await prisma.priceApproval.findUnique({ where: { id } });
  if (!row) throw AppError.notFound("Request not found");
  if (row.status !== "PENDING") throw new AppError(409, "This request was already decided", { code: "ALREADY_DECIDED" });
  if (decision === "APPROVE") {
    await applyAdjustment(row.orderId, Number(row.requestedAdjustment), `Approved price cut${row.requestedByName ? ` asked by ${row.requestedByName}` : ""}${note ? ` — ${note}` : ""}`);
  }
  const name = await adminName(adminId);
  const done = await prisma.priceApproval.updateMany({
    where: { id, status: "PENDING" },
    data: { status: decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedByAdminId: adminId, decidedByName: name, decidedAt: new Date(), decisionNote: note },
  });
  if (!done.count) throw new AppError(409, "This request was already decided", { code: "ALREADY_DECIDED" });
  if (decision === "REJECT") {
    const order = await prisma.order.findUnique({ where: { id: row.orderId }, select: { status: true } });
    if (order) {
      await prisma.orderStatusHistory.create({ data: { orderId: row.orderId, status: order.status, note: `Price cut not approved${note ? ` — ${note}` : ""}`, changedByAdminId: adminId } });
    }
  }
  return approvalDto(await prisma.priceApproval.findUniqueOrThrow({ where: { id } }));
}
