/**
 * The search box asks for results while the shopper is still typing, so the log holds "bl", "bla", "blac" on the way to
 * "black". Shown as "Popular searches" those fragments are noise. A query is a fragment when a longer logged query
 * continues the same word ("blac" → "black"); "jacket" beside "jacket black" is a whole search and stays. Anything under
 * three characters is dropped too: nobody means "li". The order of what remains is kept.
 */
export function wholeSearchesOnly(queries: string[]): string[] {
  const all = queries.map((q) => q.trim().toLowerCase()).filter(Boolean);
  const isFragment = (q: string) => all.some((other) => other.length > q.length && other.startsWith(q) && other[q.length] !== " ");
  const seen = new Set<string>();
  return all.filter((q) => {
    if (q.length < 3 || seen.has(q) || isFragment(q)) return false;
    seen.add(q);
    return true;
  });
}
