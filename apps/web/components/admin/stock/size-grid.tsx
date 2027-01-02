"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { StockGlanceProduct, StockGlanceSize } from "@/lib/api/stock-smart";
import { formatPriceWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ItemThumb } from "./item-thumb";
import { num } from "./stock-shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/**
 * Every product with its sizes side by side (owner 2026-12-25): the whole shop on one screen, instead of one row per
 * size. A cell is the pieces on the shelf; red = none left or owed, amber = runs out before a delivery could arrive.
 */

const FIRST = 12;
const BLANK = new Set(["", "-", "standard", "default"]);
const word = (s: string | null) => (s && !BLANK.has(s.trim().toLowerCase()) ? s.trim() : null);

/** A product sold in several colours gets a line per colour; one colour (already in the name) needs no line title. */
export function linesOf(p: StockGlanceProduct): Array<{ color: string | null; sizes: StockGlanceSize[] }> {
  const by = new Map<string, StockGlanceSize[]>();
  for (const s of p.sizes) by.set(word(s.color) ?? "", [...(by.get(word(s.color) ?? "") ?? []), s]);
  return [...by].map(([color, sizes]) => ({ color: by.size > 1 ? color || "Other" : null, sizes }));
}

const TONE: Record<StockGlanceSize["status"], string> = {
  NEEDS_FILL: "bg-danger-soft text-danger-fg",
  OUT: "bg-danger-soft text-danger-fg",
  LOW: "bg-warning-soft text-warning-fg",
  OK: "bg-surface-muted text-fg",
  EMPTY: "bg-transparent text-fg-subtle ring-1 ring-inset ring-line-subtle",
};
function sayOf(s: StockGlanceSize): string {
  if (s.owed > 0) return `${num(s.owed)} owed to customers`;
  if (s.status === "OUT") return "none left";
  if (s.status === "EMPTY") return "none in stock";
  if (s.daysLeft === null) return "no sales in 30 days";
  return s.daysLeft === 0 ? "lasts under a day" : `lasts about ${num(s.daysLeft)} ${s.daysLeft === 1 ? "day" : "days"}`;
}

export function SizeGrid({ products, showCost, onOpen }: { products: StockGlanceProduct[]; showCost: boolean; onOpen: (sku: string, variantId: string) => void }) {
  const t = useUiWords();
  const [all, setAll] = useState(false);
  // a product with nothing on the shelf, nothing owed and no sales isn't stock any more
  const live = products.filter((p) => p.onShelf > 0 || p.owed > 0 || p.perDay > 0);
  if (!live.length) return null;
  const shown = all ? live : live.slice(0, FIRST);
  return (
    <section aria-labelledby="stock-sizes" className="space-y-3" data-testid="stock-size-grid">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="stock-sizes" className="ui-heading"><UiText>Every size</UiText></h2>
        <p className="flex items-center gap-3 text-xs text-fg-muted">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-warning-solid" aria-hidden="true" /><UiText>Running low</UiText></span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-danger-solid" aria-hidden="true" /><UiText>None left or owed</UiText></span>
        </p>
      </div>
      <ul className="divide-y divide-line-subtle overflow-hidden ui-card">
        {shown.map((p) => (
          <li key={p.productId} className="grid gap-x-5 gap-y-3 p-3 sm:px-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:items-center" data-testid="stock-size-row">
            <div className="flex min-w-0 items-center gap-3">
              <ItemThumb imageUrl={p.imageUrl} name={p.name} />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-medium leading-snug text-fg">{p.name}</p>
                <p className="text-xs tabular-nums text-fg-muted">
                  <span className="font-semibold text-fg"><UiText>{num(p.onShelf)} pcs</UiText></span>
                  {showCost && p.cost !== null && <> · {formatPriceWhole(p.cost)}</>}
                  {p.perDay > 0 && <> · <UiText>{num(p.perDay)}/day</UiText></>}
                </p>
              </div>
            </div>
            <div className="min-w-0 space-y-2">
              {linesOf(p).map((line) => (
                <div key={line.color ?? "one"} className="min-w-0">
                  {line.color && <p className="mb-1 text-xs text-fg-muted">{line.color}</p>}
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1.5">
                    {line.sizes.map((s) => (
                      <li key={s.variantId}>
                        <button
                          type="button"
                          onClick={() => onOpen(s.sku, s.variantId)}
                          title={t(sayOf(s))}
                          aria-label={`${p.name}, ${[line.color, word(s.size)].filter(Boolean).join(" ") || s.sku}: ${num(s.onShelf)} on the shelf, ${sayOf(s)}`}
                          data-testid={`stock-size-${s.sku}`}
                          className={cn("flex min-h-12 w-full flex-col items-center justify-center rounded-lg px-1 py-1 transition-opacity duration-fast hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40", TONE[s.status])}
                        >
                          <span className="max-w-full truncate text-xs opacity-80">{word(s.size) ?? t("One size")}</span>
                          <span className="text-base font-semibold leading-tight tabular-nums">{s.owed > 0 && s.onShelf === 0 ? `−${num(s.owed)}` : num(s.onShelf)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </li>
        ))}
        {live.length > FIRST && (
          <li className="p-2 text-center">
            <Button variant="ghost" size="sm" onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? "Show fewer" : `Show all ${live.length} products`}</Button>
          </li>
        )}
      </ul>
    </section>
  );
}
