import { useEffect, useRef, useState } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

/**
 * A list's search box whose text lives in the URL: it types into local state, and the URL gets it a moment after the last
 * key, so typing doesn't spam history or refetch per keystroke. Back, Forward or a cleared search moves the URL
 * underneath the box, so the box follows.
 *
 * A click writes a waiting search at once. Next drops a page change that is still loading when the address is rewritten,
 * so a result opened right after typing never opened. Window capture runs before the click's own handler: the address is
 * written first and the page change is the last word.
 */
export function useSearchInUrl(inUrl: string, write: (search: string) => void): [string, (search: string) => void] {
  const [search, setSearch] = useState(inUrl);
  const debounced = useDebouncedValue(search, 350);
  const latest = useRef({ search, inUrl, write });
  latest.current = { search, inUrl, write };

  useEffect(() => {
    // Already written by a click, or the box moved on since: nothing to do.
    if (debounced === latest.current.search && debounced !== latest.current.inUrl) latest.current.write(debounced);
  }, [debounced]);
  useEffect(() => setSearch(inUrl), [inUrl]);
  useEffect(() => {
    const flush = () => {
      const now = latest.current;
      if (now.search !== now.inUrl) now.write(now.search);
    };
    window.addEventListener("click", flush, true);
    return () => window.removeEventListener("click", flush, true);
  }, []);

  return [search, setSearch];
}
