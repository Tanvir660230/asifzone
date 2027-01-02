import type { Order } from "@clothing-brand/shared";

/** A line for the New order cart, from something this customer bought before. */
export interface RepeatLine {
  variantId: string;
  productId: string;
  productName: string;
  size: string;
  color: string;
  maxQuantity: number;
  quantity: number;
}

const words = (name: string, size: string, color: string) => `${name} (${[size, color].filter(Boolean).join(", ")})`;

/**
 * "Same items again": the lines of an earlier order that can be sold now, at most what is left of each, and a sentence for
 * each one that can't or comes up short. Prices are not copied: the new order is priced as of today.
 */
export function repeatOrderLines(items: NonNullable<Order["items"]>): { lines: RepeatLine[]; missing: string[] } {
  const lines = new Map<string, RepeatLine>();
  const missing: string[] = [];
  const wanted = new Map<string, number>();
  for (const i of items) wanted.set(i.variantId, (wanted.get(i.variantId) ?? 0) + i.quantity);
  for (const i of items) {
    if (!wanted.has(i.variantId)) continue;
    const quantity = wanted.get(i.variantId)!;
    wanted.delete(i.variantId);
    const name = words(i.live?.productName ?? i.productNameSnapshot, i.sizeSnapshot, i.colorSnapshot);
    if (!i.live) missing.push(`${name} is no longer sold`);
    else if (i.live.maxStock <= 0) missing.push(`${name} is out of stock`);
    else {
      if (i.live.maxStock < quantity) missing.push(`only ${i.live.maxStock} of ${name} left`);
      lines.set(i.variantId, {
        variantId: i.variantId,
        productId: i.live.productId,
        productName: i.live.productName,
        size: i.sizeSnapshot,
        color: i.colorSnapshot,
        maxQuantity: i.live.maxStock,
        quantity: Math.min(quantity, i.live.maxStock),
      });
    }
  }
  return { lines: [...lines.values()], missing };
}
