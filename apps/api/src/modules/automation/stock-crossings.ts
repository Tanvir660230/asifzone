/** When a size ran low, read back from its stock now over its stock history. No database here. */
export interface Movement {
  id: string;
  change: number;
  createdAt: Date;
}

/** Every movement that took the stock from above `low` to it or under it, newest first. `movements` is newest first and
 * runs up to now. Stock that was low from the start never crossed, so it is not here. */
export function stockCrossings(stockNow: number, movements: readonly Movement[], low: number): Movement[] {
  const out: Movement[] = [];
  let after = stockNow;
  for (const m of movements) {
    const before = after - m.change;
    if (before > low && after <= low) out.push(m);
    after = before;
  }
  return out;
}

/** The movement that made it low as it is now; null when it isn't low, or has been for as long as the history goes. */
export function wentLowAt(stockNow: number, movements: readonly Movement[], low: number): Movement | null {
  return stockNow > low ? null : (stockCrossings(stockNow, movements, low)[0] ?? null);
}
