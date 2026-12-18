/**
 * "N new — show" while the list holds still: count the orders placed after the hold began, not `total now − total then`
 * (one order leaving the view and one arriving used to net to 0). `baseline` is the newest placed time seen when the hold
 * started; `items` is a newest-first peek of the same view.
 */
export function countArrivals(baseline: string | null | undefined, items: ReadonlyArray<{ createdAt: string }>): number {
  if (!baseline) return 0;
  const since = Date.parse(baseline);
  if (Number.isNaN(since)) return 0;
  return items.filter((o) => Date.parse(o.createdAt) > since).length;
}
