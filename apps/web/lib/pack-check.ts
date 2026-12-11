import type { PackItemLine } from "@clothing-brand/shared";

export interface PackTally {
  /** Pieces counted per variant, never more than the order asks for. */
  counts: Record<string, number>;
  /** Scanned codes that fit no line still waiting (not in the order, or one piece too many). */
  extra: string[];
  /** Every piece of the order has been scanned and nothing else. */
  complete: boolean;
}

/** Matches each scanned sticker (barcode or SKU, any case) to the order's lines, in scan order. */
export function tallyPack(items: PackItemLine[], scanned: string[]): PackTally {
  const counts: Record<string, number> = Object.fromEntries(items.map((i) => [i.variantId, 0]));
  const extra: string[] = [];
  for (const raw of scanned) {
    const code = raw.trim().toUpperCase();
    const line = items.find((i) => counts[i.variantId]! < i.quantity && i.codes.some((c) => c.toUpperCase() === code));
    if (line) counts[line.variantId]! += 1;
    else extra.push(raw.trim());
  }
  const complete = extra.length === 0 && items.every((i) => counts[i.variantId] === i.quantity);
  return { counts, extra, complete };
}

export const packLineName = (l: Pick<PackItemLine, "productName" | "color" | "size">) => [l.productName, l.color, l.size].filter(Boolean).join(" · ");
