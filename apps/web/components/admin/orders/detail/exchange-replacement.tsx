"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { getProductBySlug, getProductFamilies, listStorefrontProducts } from "@/lib/api/storefront";
import { cn } from "@/lib/utils";
import { VariantChooser } from "@/components/orders/adjustments/product-picker";
import { UiText } from "@/components/ui/ui-text";

const tile = (on: boolean) =>
  cn("min-h-11 rounded-xl border px-3 py-1.5 text-left text-sm transition-colors", on ? "border-accent bg-accent text-accent-fg" : "border-line-strong bg-surface hover:border-line-strong");

/**
 * What the customer takes instead. A colour is often its own product, linked to the others by a product family, so the
 * choice is two steps: which product (the same one, a family member, or any product found by search), then which size.
 * The server prices whatever is picked, including a dearer or cheaper product.
 */
export function ExchangeReplacement({
  ownSlug,
  ownVariantId,
  now,
  selected,
  onSelect,
  onProductChange,
}: {
  /** The product the customer has; null when it is no longer in the catalogue. */
  ownSlug: string | null;
  ownVariantId: string | null;
  /** "XXL / Black" — what the customer has now. */
  now: string;
  selected: string | null;
  onSelect: (variantId: string | null) => void;
  /** Told when the choice moves to another product, so the form can suggest "wants another colour". */
  onProductChange?: (other: boolean) => void;
}) {
  const [slug, setSlug] = useState<string | null>(ownSlug);
  const [searching, setSearching] = useState(!ownSlug);
  const [query, setQuery] = useState("");
  const search = query.trim();

  useEffect(() => {
    setSlug(ownSlug);
    setSearching(!ownSlug);
    setQuery("");
  }, [ownSlug]);

  const own = useQuery({ queryKey: ["product-slug", ownSlug], queryFn: () => getProductBySlug(ownSlug!), enabled: Boolean(ownSlug) });
  const ownId = own.data?.product.id ?? null;
  const families = useQuery({ queryKey: ["product-families-for", ownId], queryFn: () => getProductFamilies(ownId!), enabled: Boolean(ownId) });
  const picked = useQuery({ queryKey: ["product-slug", slug], queryFn: () => getProductBySlug(slug!), enabled: Boolean(slug) });
  const results = useQuery({
    queryKey: ["exchange-product-search", search],
    queryFn: () => listStorefrontProducts({ search, pageSize: 6 }),
    enabled: searching && search.length >= 2,
  });

  const pick = (next: string) => {
    if (next === slug) return;
    setSlug(next);
    onSelect(null);
    onProductChange?.(next !== ownSlug);
  };

  // Family members other than the product itself, once each (a product can sit in two families).
  const siblings = new Map<string, { slug: string; label: string; available: boolean }>();
  for (const f of families.data ?? []) {
    for (const m of f.members) if (m.slug !== ownSlug && !siblings.has(m.slug)) siblings.set(m.slug, m);
  }
  const foundElsewhere = Boolean(slug) && slug !== ownSlug && !siblings.has(slug!);

  return (
    <div className="space-y-3">
      <div data-testid="exchange-product">
        <p className="mb-1.5 text-sm font-medium text-fg">
          <UiText>Which product</UiText> <span className="font-normal text-fg-muted">(now {now})</span>
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Product to give instead">
          {ownSlug && (
            <button type="button" aria-pressed={slug === ownSlug} onClick={() => pick(ownSlug)} className={tile(slug === ownSlug)}>
              <UiText>Same product</UiText>
            </button>
          )}
          {[...siblings.values()].map((m) => (
            <button key={m.slug} type="button" aria-pressed={slug === m.slug} onClick={() => pick(m.slug)} className={tile(slug === m.slug)} data-testid="exchange-family-member">
              <span className="block font-medium"><UiText>{m.label}</UiText></span>
              {!m.available && <span className={cn("block text-xs", slug === m.slug ? "text-accent-fg" : "text-fg-muted")}><UiText>Out of stock</UiText></span>}
            </button>
          ))}
          {foundElsewhere && picked.data && (
            <button type="button" aria-pressed className={tile(true)}>
              {picked.data.product.name}
            </button>
          )}
          <button type="button" aria-expanded={searching} onClick={() => setSearching((s) => !s)} className={tile(false)} data-testid="exchange-other-product">
            <Search size={14} className="mr-1 inline-block align-[-2px]" aria-hidden="true" />
            <UiText>Another product</UiText>
          </button>
        </div>
        {searching && (
          <div className="mt-2 space-y-1">
            <Input aria-label="Search products" placeholder="Search products…" value={query} onChange={(e) => setQuery(e.target.value)} />
            {search.length < 2 ? (
              <p className="text-xs text-fg-muted">Type at least 2 letters.</p>
            ) : results.isError ? (
              <p className="text-xs text-danger-fg">Couldn&apos;t search — try again.</p>
            ) : results.isFetching ? (
              <p className="text-xs text-fg-muted" aria-live="polite">
                <UiText>Searching…</UiText>
              </p>
            ) : (results.data?.items.length ?? 0) === 0 ? (
              <p className="text-xs text-fg-muted" aria-live="polite">
                <UiText>No products found.</UiText>
              </p>
            ) : (
              <ul className="ui-inset max-h-56 overflow-y-auto" aria-label="Search results">
                {results.data!.items.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => {
                        pick(p.slug);
                        setSearching(false);
                        setQuery("");
                      }}
                      className="flex min-h-11 w-full items-center px-3 py-1.5 text-left text-sm text-fg hover:bg-surface-muted"
                    >
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div data-testid="exchange-variant">
        <p className="mb-1.5 text-sm font-medium text-fg"><UiText>New size</UiText></p>
        {!slug ? (
          <p className="text-sm text-fg-muted">This product is no longer in the catalogue — search for the product to give instead.</p>
        ) : picked.isError ? (
          <p className="text-sm text-danger-fg">Couldn&apos;t load the sizes — try again.</p>
        ) : !picked.data ? (
          <div className="h-11 rounded-xl ui-skeleton" aria-busy="true" />
        ) : (
          <VariantChooser product={picked.data.product} exclude={ownVariantId ? [ownVariantId] : []} selected={selected} onSelect={onSelect} />
        )}
      </div>
    </div>
  );
}
