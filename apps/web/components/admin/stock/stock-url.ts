/** Change the Stock page's query string in place. The search box, the filters and the tiles all write it, so each starts
 *  from what the address bar says now: a copy kept from the last render undid a filter chosen a moment earlier. */
export function writeStockQuery(change: (query: URLSearchParams) => void) {
  const now = window.location.search.replace(/^\?/, "");
  const next = new URLSearchParams(now);
  change(next);
  const s = next.toString();
  if (s !== new URLSearchParams(now).toString()) window.history.replaceState(null, "", s ? `${window.location.pathname}?${s}` : window.location.pathname);
}
