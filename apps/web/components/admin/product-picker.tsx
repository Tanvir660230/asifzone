"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { Product } from "@clothing-brand/shared";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import * as productsApi from "@/lib/api/products";
import { formatPrice } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

interface ProductPickerProps {
  selected: Array<{ id: string; name: string }>;
  onChange: (selected: Array<{ id: string; name: string }>) => void;
  /** The caller shows the chosen products itself (with photos, order, labels): the picked product is handed over whole
   * and the chips under the search box are left out. */
  onPick?: (product: Product) => void;
}

/** Debounced product search-and-select, copying the pattern already used by the admin "New order"
 * page's item picker (search-as-you-type against GET /api/products) — chosen products render as
 * removable chips. */
export function ProductPicker({ selected, onChange, onPick }: ProductPickerProps) {
  const t = useUiWords();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 300);
  const [results, setResults] = useState<Product[]>([]);
  const selectedIds = new Set(selected.map((p) => p.id));

  useEffect(() => {
    if (!debouncedQuery.trim()) {
      setResults([]);
      return;
    }
    let active = true;
    productsApi
      .listProducts({ search: debouncedQuery, pageSize: 8 })
      .then((res) => active && setResults(res.items))
      .catch(() => active && setResults([]));
    return () => {
      active = false;
    };
  }, [debouncedQuery]);

  function add(product: Product) {
    if (selectedIds.has(product.id)) return;
    if (onPick) onPick(product);
    else onChange([...selected, { id: product.id, name: product.name }]);
    setQuery("");
    setResults([]);
  }

  function remove(id: string) {
    onChange(selected.filter((p) => p.id !== id));
  }

  return (
    <div>
      <Input aria-label={t("Search products by name")} placeholder="Search products by name…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {results.length > 0 && (
        <div className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-line-subtle bg-surface shadow-float">
          {results.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => add(p)}
              disabled={selectedIds.has(p.id)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors duration-150 ease-smooth hover:bg-surface-muted disabled:cursor-default disabled:opacity-40"
            >
              <span>{p.name}</span>
              <span className="text-xs text-fg-subtle">{formatPrice(p.basePrice)}</span>
            </button>
          ))}
        </div>
      )}
      {onPick ? null : selected.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {selected.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full bg-surface-hover py-1 pl-3 pr-2 text-xs text-fg">
              {p.name}
              <button
                type="button"
                onClick={() => remove(p.id)}
                aria-label={fill(t("Remove {name}"), { name: p.name })}
                className="text-fg-subtle hover:text-danger-fg"
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-xs text-fg-subtle"><UiText>No products selected yet — search above to add some.</UiText></p>
      )}
    </div>
  );
}
