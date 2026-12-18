/**
 * The review to put in front of an unsure shopper on a landing page: a written one (10+ characters) of four stars or more;
 * among those the best-rated, a verified buyer's first, then the fuller text (counted up to a short paragraph). Null when
 * none qualifies — the page then shows no quote at all, never a made-up one.
 */
export function pickHighlight<R extends { rating: number; body: string; isVerifiedPurchase?: boolean }>(reviews: R[]): R | null {
  const score = (r: R) => r.rating * 1000 + (r.isVerifiedPurchase ? 500 : 0) + Math.min(r.body.trim().length, 160);
  let best: R | null = null;
  for (const r of reviews) {
    if (r.rating < 4 || r.body.trim().length < 10) continue;
    if (best === null || score(r) > score(best)) best = r;
  }
  return best;
}
