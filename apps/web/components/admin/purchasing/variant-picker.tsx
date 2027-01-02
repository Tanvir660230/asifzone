"use client";

import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SearchInput } from "@/components/ui/search-input";
import * as purchasingApi from "@/lib/api/purchasing";
import type { PurchasableVariant } from "@/lib/api/purchasing";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** Picks a stock-tracked variant by SKU or product name (purchasing.read lookup). Shows the chosen variant; "Change"
 * reopens the search. Used by purchase orders, receipts and returns (and manufacturing — `kind` keeps a recipe's picker to
 * materials). */
export function VariantPicker({ value, onChange, label = "Variant", kind }: { value: PurchasableVariant | null; onChange: (v: PurchasableVariant | null) => void; label?: string; kind?: "MATERIAL" | "FINISHED" }) {
  const say = useUiWords();
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const listId = useId();
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(t);
  }, [term]);
  const results = useQuery({ queryKey: purchasingApi.purchasingDocKeys.variants(debounced, kind), queryFn: () => purchasingApi.searchVariants(debounced, kind), enabled: !value && debounced.length >= 2 });

  if (value) {
    return (
      <div className="ui-card flex min-h-10 items-center justify-between gap-2 px-3 py-2 text-sm">
        <span className="min-w-0">
          <span className="font-mono text-xs text-fg-muted">{value.sku}</span>
          <span className="block truncate text-fg">{value.name}</span>
        </span>
        <button type="button" className="shrink-0 text-sm font-medium text-fg underline-offset-4 hover:underline" onClick={() => onChange(null)}><UiText>Change</UiText></button>
      </div>
    );
  }
  return (
    <div className="relative">
      <SearchInput value={term} onChange={setTerm} placeholder="Search SKU or product" aria-label={say(label)} aria-controls={listId} />
      {debounced.length >= 2 && (
        <ul id={listId} role="listbox" aria-label={fill(say("{name} results"), { name: say(label) })} className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-line bg-surface py-1 shadow-float">
          {results.isLoading && <li className="px-3 py-2 text-sm text-fg-muted"><UiText>Searching…</UiText></li>}
          {results.isError && <li className="px-3 py-2 text-sm text-danger-fg"><UiText>Search failed — try again</UiText></li>}
          {results.data?.variants.length === 0 && <li className="px-3 py-2 text-sm text-fg-muted"><UiText>No stock-tracked variant matches</UiText></li>}
          {results.data?.variants.map((v) => (
            <li key={v.id} role="option" aria-selected={false}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-accent/[0.04] focus-visible:bg-accent/[0.06] focus-visible:outline-none" onClick={() => { onChange(v); setTerm(""); }} data-testid="variant-option">
                <span className="font-mono text-xs text-fg-muted">{v.sku}</span>
                <span className="block text-fg">{v.name}</span>
                <span className="text-xs text-fg-muted"><UiText>{v.stock} in stock</UiText></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
