import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { adjustVariantStockInTx } from "../inventory/inventory.service";

/**
 * A returned parcel scanned back, then the shelf counted, then the parcel received: its pieces are in the count already,
 * so receiving them as good would put each one in stock twice (Tahafi 2026-12-25: 33 parcels scanned back 17-19 December,
 * the whole shelf counted on the 25th). Both ways of receiving a parcel (the scanner's receiveParcel, the order page's
 * receiveReturnedParcel) ask, and take the counted units back out.
 */

type Tx = Prisma.TransactionClient;

/** Which of the parcel's items were counted on the shelf after it was scanned back. The count included whatever was in the
 * shop, so those units may already be in stock (the rule reverseStockMovement uses: any count of the item since). */
export async function countedSince(db: Tx | typeof prisma, orderId: string, receivedBackAt: Date | null): Promise<{ at: Date; orderItemIds: string[] } | null> {
  if (!receivedBackAt) return null;
  const items = await db.orderItem.findMany({ where: { orderId }, select: { id: true, variantId: true } });
  const counts = await db.stockCount.groupBy({
    by: ["variantId"],
    where: { variantId: { in: items.map((i) => i.variantId) }, createdAt: { gt: receivedBackAt } },
    _max: { createdAt: true },
  });
  const at = new Map(counts.map((c) => [c.variantId, c._max.createdAt!]));
  const counted = items.filter((i) => at.has(i.variantId));
  if (!counted.length) return null;
  return { at: new Date(Math.max(...counted.map((i) => at.get(i.variantId)!.getTime()))), orderItemIds: counted.map((i) => i.id) };
}

/** Takes units back out that a later stock count had already found on the shelf: the receipt put them on the order's books
 * (the sale's cost is reversed), the count had put them in stock — together that is one piece twice. Stock ends where the
 * count left it, which may be below zero for an item sold past its shelf. */
export async function offsetCountedInTx(tx: Tx, input: { variantId: string; units: number; note: string; adminId: string; sourceId: string }) {
  const v = await tx.productVariant.findUniqueOrThrow({ where: { id: input.variantId }, select: { stock: true } });
  const result = await adjustVariantStockInTx(tx, input.variantId, -input.units, "ADJUSTMENT", input.adminId, input.note, {
    source: { type: "ParcelAlreadyCounted", id: input.sourceId },
    floor: Math.max(0, input.units - v.stock),
  });
  const mv = await tx.stockMovement.findFirstOrThrow({ where: { variantId: input.variantId, sourceType: "ParcelAlreadyCounted", sourceId: input.sourceId }, select: { id: true } });
  return { result, movementId: mv.id };
}
