interface ReviewWords {
  title?: string | null;
  body?: string | null;
  images?: string[] | null;
}

const hasWords = (r: ReviewWords) => Boolean(r.title?.trim() || r.body?.trim() || r.images?.length);

/** The first few reviews for a folded list: those that say or show something lead, whatever their rating, then the ones
 * that are only a rating and a name. Newest first inside each group (the order they arrive in). */
export function leadReviews<T extends ReviewWords>(reviews: readonly T[], limit: number): T[] {
  return [...reviews.filter(hasWords), ...reviews.filter((r) => !hasWords(r))].slice(0, limit);
}
