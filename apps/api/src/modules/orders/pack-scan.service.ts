import type { OrderStatus } from "@prisma/client";
import { prisma } from "../../config/prisma";
import type { PackCheckResponse, PackExtraLine, PackItemLine, PackScanResponse } from "@clothing-brand/shared";
import { AppError } from "../../lib/app-error";
import { applyOrderModification, previewOrderModification } from "./order-modification.service";
import { resolveOrderCode } from "../parcel-scans/parcel-resolve.service";
import { applyOrderTransition, runTransitionSideEffects } from "./order.service";

/** Statuses a label scan at the packing table moves to PACKED (a pre-shipment move, state machine T1: no stock, payment
 * or customer SMS effect). */
const PACKABLE: OrderStatus[] = ["CONFIRMED", "PROCESSING"];

/** Already with the courier: its label was used, so a scan of it at the packing table is a second copy. */
const SENT: OrderStatus[] = ["SHIPPED", "PARTIALLY_DELIVERED"];

const SELECT = { id: true, orderNumber: true, customerName: true, status: true, deletedAt: true } as const;

/**
 * Pack scan (Orders audit 2026-11-20): the packer scans the label they just stuck on, and its order becomes Packed. The
 * code is resolved like every other scan (our label barcode, order number, consignment id, Steadfast's codes). Only a
 * confirmed or processing order moves; anything else gets a plain answer and nothing changes. The move goes through the
 * order state machine (row lock, timeline entry), so a second scan — on this device or another — is a no-op.
 */
export async function packByScan(rawCode: string, adminId: string, scannedItems?: string[]): Promise<PackScanResponse> {
  const found = await resolveOrderCode(rawCode, SELECT);
  if (!found) return { result: "INVALID", message: "No order has this code — check the label" };
  const order = found.order;
  const base = { orderId: order.id, orderNumber: order.orderNumber, customerName: order.customerName };

  if (order.deletedAt) return { ...base, result: "INELIGIBLE", message: `${order.orderNumber} is in Trash — don't pack it` };
  if (order.status === "PACKED") return { ...base, result: "ALREADY_PROCESSED", message: `${order.orderNumber} is already packed` };
  if (SENT.includes(order.status)) return { ...base, result: "ALREADY_PROCESSED", message: `${order.orderNumber} has already gone to the courier` };
  if (order.status === "PENDING") return { ...base, result: "INELIGIBLE", message: `${order.orderNumber} isn't confirmed yet — confirm it first` };
  if (!PACKABLE.includes(order.status)) {
    return { ...base, result: "INELIGIBLE", message: `${order.orderNumber} is ${order.status.toLowerCase().replace(/_/g, " ")} — nothing to pack` };
  }

  if (scannedItems) {
    const mismatch = compareItems(await packItemsOf(order.id), await namesOf(scannedItems));
    if (mismatch) {
      const what = [
        mismatch.missing.length ? `missing ${mismatch.missing.map((m) => `${m.quantity} × ${lineName(m)}`).join(", ")}` : null,
        mismatch.extra.length ? `not in this order: ${mismatch.extra.map((e) => `${e.quantity} × ${e.name ?? e.code}`).join(", ")}` : null,
      ].filter(Boolean).join("; ");
      return { ...base, result: "INELIGIBLE", message: `${order.orderNumber} — ${what}`, mismatch };
    }
  }

  // Re-checked under the row lock: an order shipped or cancelled since the lookup must not be moved back to Packed
  // (Shipped → Packed is a legal correction, so the state machine alone would allow it).
  const outcome = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<Array<{ status: OrderStatus }>>`SELECT status FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
    if (!locked || !PACKABLE.includes(locked.status)) return null;
    return applyOrderTransition(tx, order.id, { status: "PACKED", note: scannedItems ? "Packed — label scanned, items checked at the packing table" : "Packed — label scanned at the packing table" }, { adminId, quietNoop: true });
  });
  if (!outcome) return { ...base, result: "INELIGIBLE", message: `${order.orderNumber} changed while scanning — open it to check` };
  await runTransitionSideEffects(outcome);
  return { ...base, result: "ACCEPTED", previousStatus: outcome.previousStatus as "CONFIRMED" | "PROCESSING", message: `${order.orderNumber} · ${order.customerName} — packed` };
}

const lineName = (l: { productName: string; size: string | null; color: string | null }) => [l.productName, l.color, l.size].filter(Boolean).join(" · ");
const up = (s: string) => s.trim().toUpperCase();

/** What the order should hold, one line per variant, in the order's own item order. */
async function packItemsOf(orderId: string): Promise<PackItemLine[]> {
  const items = await prisma.orderItem.findMany({
    where: { orderId },
    orderBy: { id: "asc" },
    select: { variantId: true, quantity: true, productNameSnapshot: true, sizeSnapshot: true, colorSnapshot: true },
  });
  const variants = await prisma.productVariant.findMany({ where: { id: { in: [...new Set(items.map((i) => i.variantId))] } }, select: { id: true, sku: true, barcode: true } });
  const codesOf = new Map(variants.map((v) => [v.id, [v.barcode, v.sku].filter((c): c is string => Boolean(c))]));
  const lines = new Map<string, PackItemLine>();
  for (const i of items) {
    const l = lines.get(i.variantId) ?? {
      variantId: i.variantId,
      productName: i.productNameSnapshot,
      size: i.sizeSnapshot,
      color: i.colorSnapshot,
      quantity: 0,
      codes: codesOf.get(i.variantId) ?? [],
    };
    l.quantity += i.quantity;
    lines.set(i.variantId, l);
  }
  return [...lines.values()];
}

/** Each scanned sticker code with the variant it belongs to (barcode first, then SKU), or none. */
async function namesOf(codes: string[]): Promise<Array<{ code: string; variantId: string | null; name: string | null }>> {
  const wanted = [...new Set(codes.map(up))];
  const variants = wanted.length
    ? await prisma.productVariant.findMany({
        where: { OR: [{ barcode: { in: wanted, mode: "insensitive" } }, { sku: { in: wanted, mode: "insensitive" } }] },
        select: { id: true, sku: true, barcode: true, size: true, color: true, product: { select: { name: true } } },
      })
    : [];
  const byCode = new Map<string, (typeof variants)[number]>();
  for (const v of variants) if (v.barcode) byCode.set(up(v.barcode), v);
  for (const v of variants) if (!byCode.has(up(v.sku))) byCode.set(up(v.sku), v);
  return codes.map((c) => {
    const v = byCode.get(up(c));
    return { code: up(c), variantId: v?.id ?? null, name: v ? lineName({ productName: v.product.name, size: v.size, color: v.color }) : null };
  });
}

/** Null when the scanned pieces are exactly the order's items; otherwise what is missing and what is extra. */
function compareItems(expected: PackItemLine[], scanned: Array<{ code: string; variantId: string | null; name: string | null }>) {
  const left = new Map(expected.map((e) => [e.variantId, e.quantity]));
  const extra = new Map<string, PackExtraLine>();
  for (const s of scanned) {
    const n = s.variantId ? (left.get(s.variantId) ?? 0) : 0;
    if (s.variantId && n > 0) {
      left.set(s.variantId, n - 1);
      continue;
    }
    const key = s.variantId ?? s.code;
    const e = extra.get(key) ?? { code: s.code, variantId: s.variantId, name: s.name, quantity: 0 };
    e.quantity += 1;
    extra.set(key, e);
  }
  const missing = expected.filter((e) => (left.get(e.variantId) ?? 0) > 0).map((e) => ({ ...e, quantity: left.get(e.variantId)! }));
  return missing.length || extra.size ? { missing, extra: [...extra.values()] } : null;
}

/** Two-scan pack, first step: the label's order and the items to put in — the same checks as packing, nothing changes. */
export async function checkPack(rawCode: string): Promise<PackCheckResponse> {
  const found = await resolveOrderCode(rawCode, SELECT);
  if (!found) return { ok: false, message: "No order has this code — check the label" };
  const order = found.order;
  const base = { orderId: order.id, orderNumber: order.orderNumber, customerName: order.customerName };
  if (order.deletedAt) return { ...base, ok: false, message: `${order.orderNumber} is in Trash — don't pack it` };
  if (order.status === "PACKED") return { ...base, ok: false, alreadyPacked: true, message: `${order.orderNumber} is already packed` };
  if (SENT.includes(order.status)) return { ...base, ok: false, alreadyPacked: true, message: `${order.orderNumber} has already gone to the courier` };
  if (order.status === "PENDING") return { ...base, ok: false, message: `${order.orderNumber} isn't confirmed yet — confirm it first` };
  if (!PACKABLE.includes(order.status)) return { ...base, ok: false, message: `${order.orderNumber} is ${order.status.toLowerCase().replace(/_/g, " ")} — nothing to pack` };
  const items = await packItemsOf(order.id);
  const pieces = items.reduce((n, i) => n + i.quantity, 0);
  return { ...base, ok: true, message: `${order.orderNumber} · ${order.customerName} — scan ${pieces} piece${pieces === 1 ? "" : "s"}`, items };
}

/**
 * "Send this instead" (two-scan pack): one piece of a confirmed or processing order is swapped for the piece in hand,
 * through the order modification flow (stock, courier-update flag, timeline), and only when the total stays the same —
 * a price change needs the customer's word, so it is refused with 409.
 */
export async function packSwap(orderId: string, input: { fromVariantId: string; toCode: string; reason?: string }, adminId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, deletedAt: true, orderNumber: true } });
  if (!order || order.deletedAt) throw AppError.notFound("Order not found");
  if (!PACKABLE.includes(order.status)) throw AppError.conflict(`${order.orderNumber} is ${order.status.toLowerCase().replace(/_/g, " ")} — it can't be changed at packing`);
  const [to] = await namesOf([input.toCode]);
  if (!to?.variantId) throw AppError.badRequest("No product has this sticker code");
  const items = await prisma.orderItem.findMany({ where: { orderId }, orderBy: { id: "asc" }, select: { variantId: true, quantity: true } });
  const from = items.find((i) => i.variantId === input.fromVariantId);
  if (!from) throw AppError.badRequest("That item isn't in this order");
  if (to.variantId === from.variantId) throw AppError.badRequest("That's the same item");

  const cart = new Map<string, number>();
  for (const i of items) cart.set(i.variantId, (cart.get(i.variantId) ?? 0) + i.quantity);
  cart.set(from.variantId, cart.get(from.variantId)! - 1);
  if (cart.get(from.variantId) === 0) cart.delete(from.variantId);
  cart.set(to.variantId, (cart.get(to.variantId) ?? 0) + 1);
  const next = [...cart.entries()].map(([variantId, quantity]) => ({ variantId, quantity }));

  const actor = { type: "ADMIN" as const, adminId };
  const reason = input.reason?.trim() || `Swapped at packing: sent ${to.name ?? to.code} instead`;
  const preview = await previewOrderModification(orderId, { items: next, reason }, actor);
  if (preview.difference.total !== 0) {
    throw AppError.conflict(`The price differs by ${Math.abs(preview.difference.total)} — change the order with the customer's OK instead`);
  }
  await applyOrderModification(orderId, { items: next, reason, previewToken: preview.previewToken }, actor);
  return { ok: true, orderId, items: await packItemsOf(orderId) };
}
