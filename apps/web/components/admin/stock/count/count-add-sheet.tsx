"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, CircleHelp, CloudOff, FolderPlus, Plus, Search } from "lucide-react";
import type { CountCatalogCategory, CountCatalogProduct, CountCatalogVariant, CountSessionKind } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { getErrorMessage } from "@/lib/api-client";
import * as countApi from "@/lib/api/stock-count";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

export interface AddedToCount {
  /** What to show on the count afterwards (the product's name, or the category's). */
  focus: string;
  variantIds: string[];
  added: number;
}

/**
 * "Add to this count" (owner 2026-12-02: a jacket on the shelf wasn't on the cycle count). Search the whole shop by any
 * words — name, colour, size, code — and add a product (every size), just the sizes you pick, or a whole category.
 * What each answer means:
 * - already on the count → a tick; "Show it" jumps to it;
 * - an off-sale size the books still hold → offered (it may be on the shelf), marked "off sale";
 * - not stock-tracked → listed, with why it can't be counted and a link to the product;
 * - nothing in the shop → write it down as found, not in the catalogue.
 * A blind counter sees no book figures; adding needs the network (taps don't).
 */
export function CountAddSheet({
  sessionId,
  kind,
  initialQuery,
  online,
  onClose,
  onAdded,
  onShow,
  onUnknown,
}: {
  sessionId: string;
  kind: CountSessionKind;
  initialQuery: string;
  online: boolean;
  onClose: () => void;
  onAdded: (r: AddedToCount) => void;
  onShow: (productName: string) => void;
  onUnknown: (prefill: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const q = useDebouncedValue(query.trim(), 250);
  const search = useQuery({
    queryKey: countApi.countKeys.catalog(sessionId, q),
    queryFn: ({ signal }) => countApi.searchCountCatalog(sessionId, q, { signal }),
    enabled: q.length >= 2,
    placeholderData: (prev) => prev,
    staleTime: 15_000,
  });
  const add = useMutation({
    mutationFn: (v: { input: Parameters<typeof countApi.addCountLines>[1]; focus: string; variantIds: string[] }) => countApi.addCountLines(sessionId, v.input),
    onSuccess: (r, v) => {
      if (r.added === 0) toast.info("Already on this count");
      else toast.success(`Added ${r.added} ${r.added === 1 ? "item" : "items"} — ${v.focus}`);
      onAdded({ focus: v.focus, variantIds: v.variantIds, added: r.added });
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't add it")),
  });

  const data = q.length >= 2 ? search.data : undefined;
  const nothing = data && data.products.length === 0 && data.categories.length === 0;
  return (
    <Modal
      open
      onClose={onClose}
      title="Add to this count"
      description={kind === "CYCLE" ? "A cycle count has only what's due today. Find anything else in the shop and add it." : "Find anything in the shop — by name, colour, size or code — and add it."}
      widthClassName="max-w-lg"
      footer={
        <button type="button" onClick={() => onUnknown(query.trim())} className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-fg-muted hover:text-fg">
          <CircleHelp size={15} aria-hidden="true" /> <UiText>Found something that isn&apos;t in the shop at all?</UiText>
        </button>
      }
    >
      <div className="space-y-3">
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. light ash full sleeve" className="pl-9" aria-label="Search the shop" enterKeyHint="search" />
        </div>
        {!online && (
          <p role="status" className="flex items-center gap-2 rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-fg">
            <CloudOff size={15} aria-hidden="true" /> <UiText>No network — adding needs it. Your counted taps are safe on this phone.</UiText>
          </p>
        )}

        <div aria-live="polite" className="space-y-2.5">
          {q.length < 2 ? (
            <p className="px-1 py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>Type at least 2 letters. Every word must match — “black full xl” finds that size.</UiText></p>
          ) : search.isError && !data ? (
            <ErrorState onRetry={() => void search.refetch()} />
          ) : !data ? (
            <>
              <Skeleton className="h-28 w-full rounded-2xl" />
              <Skeleton className="h-28 w-full rounded-2xl" />
            </>
          ) : nothing ? (
            <div className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center">
              <p className="text-sm text-fg">Nothing in the shop matches “{q}”.</p>
              <p className="mt-1 text-xs text-fg-muted"><UiText>Try fewer words, or the code on the sticker.</UiText></p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => onUnknown(q)}>
                <CircleHelp size={14} aria-hidden="true" /> Note it as found, not in the shop
              </Button>
            </div>
          ) : (
            <>
              {data.categories.map((c) => (
                <CategoryRow key={c.categoryId} category={c} disabled={!online || add.isPending} onAdd={() => add.mutate({ input: { categoryIds: [c.categoryId] }, focus: c.name, variantIds: [] })} />
              ))}
              {data.products.map((p) => (
                <ProductResult
                  key={p.productId}
                  product={p}
                  disabled={!online || add.isPending}
                  onAdd={(variantIds) => add.mutate({ input: { variantIds }, focus: p.name, variantIds })}
                  onShow={() => onShow(p.name)}
                />
              ))}
              {data.products.length >= 15 && <p className="px-1 text-center text-xs text-fg-muted"><UiText>Showing the first 15 — add a word to narrow it down.</UiText></p>}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function CategoryRow({ category: c, disabled, onAdd }: { category: CountCatalogCategory; disabled: boolean; onAdd: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-accent/[0.035] px-3.5 py-3">
      <FolderPlus size={20} className="shrink-0 text-fg-muted" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-fg">All of {c.name}</p>
        <p className="text-xs text-fg-muted">
          {c.products} {c.products === 1 ? "product" : "products"} · {c.notOnCount === 0 ? "all on this count" : `${c.notOnCount} sizes not on it`}
        </p>
      </div>
      {c.notOnCount > 0 && (
        <Button variant="outline" size="sm" onClick={onAdd} disabled={disabled}>
          <Plus size={14} aria-hidden="true" /> Add {c.notOnCount}
        </Button>
      )}
    </div>
  );
}

/** Picked by default: the sizes the words point at ("… xl", "… black"), else every size on sale not on the count yet. */
function defaultPick(variants: CountCatalogVariant[]): Set<string> {
  const open = variants.filter((v) => !v.onCount);
  const narrowed = variants.some((v) => !v.matches) && open.some((v) => v.matches);
  return new Set(open.filter((v) => (narrowed ? v.matches : v.active)).map((v) => v.variantId));
}

function ProductResult({ product: p, disabled, onAdd, onShow }: { product: CountCatalogProduct; disabled: boolean; onAdd: (variantIds: string[]) => void; onShow: () => void }) {
  const [picked, setPicked] = useState(() => defaultPick(p.variants));
  // A new search result for the same product (the words changed) re-picks.
  const key = p.variants.map((v) => `${v.variantId}:${v.onCount ? 1 : 0}:${v.matches ? 1 : 0}`).join(",");
  useEffect(() => setPicked(defaultPick(p.variants)), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const colours = new Set(p.variants.map((v) => v.color)).size;
  const onCount = p.variants.filter((v) => v.onCount).length;
  const allOn = p.variants.length > 0 && onCount === p.variants.length;
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <article className={cn("rounded-2xl border bg-surface px-3.5 py-3", p.tracked ? "border-line-subtle" : "border-dashed border-line-strong")}>
      <div className="flex items-start gap-3">
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-xl bg-accent/[0.04] object-cover" loading="lazy" />
        ) : (
          <div className="h-12 w-12 shrink-0 rounded-xl bg-accent/[0.05]" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="ui-subheading">{p.name}</h3>
          <p className="mt-0.5 text-xs text-fg-muted">
            {[p.categoryName, p.status !== "PUBLISHED" ? "Not on sale" : null, p.fillToOrder ? "Made to order" : null, onCount > 0 && !allOn ? `${onCount} of ${p.variants.length} on this count` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </div>

      {!p.tracked ? (
        <p className="mt-2.5 text-xs text-fg-muted">
          Stock isn&apos;t tracked for this product, so it can&apos;t be counted. Turn on <span className="font-medium text-fg"><UiText>Track stock</UiText></span> on the product first.{" "}
          <Link href={`/admin/products/${p.productId}`} className="font-medium text-accent underline-offset-2 hover:underline">
            <UiText>Open product</UiText>
          </Link>
        </p>
      ) : p.variants.length === 0 ? (
        <p className="mt-2.5 text-xs text-fg-muted"><UiText>No sizes on sale or in stock.</UiText></p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={`Sizes of ${p.name}`}>
            {p.variants.map((v) => {
              const on = picked.has(v.variantId);
              const label = colours > 1 ? `${v.color} ${v.size}` : v.size;
              return (
                <button
                  key={v.variantId}
                  type="button"
                  disabled={v.onCount}
                  aria-pressed={v.onCount ? undefined : on}
                  onClick={() => toggle(v.variantId)}
                  title={v.sku}
                  className={cn(
                    "flex min-h-[44px] min-w-[52px] flex-col items-center justify-center rounded-xl border px-2.5 py-1 text-sm font-semibold transition-colors",
                    v.onCount
                      ? "border-transparent bg-success-soft text-success-fg"
                      : on
                        ? "border-fg bg-fg text-surface"
                        : cn("bg-surface text-fg hover:border-line-strong", v.active ? "border-line" : "border-dashed border-line-strong"),
                  )}
                >
                  <span className="flex items-center gap-1">
                    {v.onCount && <Check size={13} aria-hidden="true" />}
                    {label}
                  </span>
                  {(v.books !== null || !v.active) && (
                    <span className={cn("text-2xs font-normal", on && !v.onCount ? "text-surface/75" : "text-fg-muted")}>
                      {!v.active ? "off sale" : `books ${v.books}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex items-center gap-2">
            {allOn ? (
              <Button variant="outline" size="sm" className="flex-1" onClick={onShow}>
                <Check size={14} aria-hidden="true" /> On this count — show it
              </Button>
            ) : (
              <>
                <Button size="sm" className="flex-1" onClick={() => onAdd([...picked])} disabled={disabled || picked.size === 0}>
                  <Plus size={14} aria-hidden="true" /> {picked.size === 0 ? "Pick sizes" : `Add ${picked.size} ${picked.size === 1 ? "size" : "sizes"}`}
                </Button>
                {onCount > 0 && (
                  <Button variant="ghost" size="sm" onClick={onShow}>
                    Show
                  </Button>
                )}
              </>
            )}
          </div>
        </>
      )}
    </article>
  );
}
