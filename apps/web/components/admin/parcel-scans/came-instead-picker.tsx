"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ScanLine, X } from "lucide-react";
import type { ShopVariantMatch } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import * as scansApi from "@/lib/api/parcel-scans";
import { getErrorMessage } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { CameraScanner, type CameraFeedback } from "./camera-scanner";
import { UiText } from "@/components/ui/ui-text";

/** One of our items that came back in place of an ordered unit — sent with the receipt as `cameInstead`. */
export interface CameInstead {
  variantId: string;
  label: string;
  quantity: number;
  damaged: boolean;
}

export const variantLabel = (v: ShopVariantMatch) => `${[v.name, v.size, v.color].filter(Boolean).join(" · ")} (${v.sku})`;

/**
 * "What came back instead?" for the units marked wrong on a line (owner D2). Scan the item's sticker, or search it: a
 * sellable piece of ours goes back into stock; tap Damaged for one that can't be sold. The ordered unit stays waiting — it
 * is with the customer. Something that isn't ours is described in the note instead.
 */
export function CameInsteadPicker({ wrong, value, onChange, itemName }: { wrong: number; value: CameInstead[]; onChange: (next: CameInstead[]) => void; itemName: string }) {
  const [term, setTerm] = useState("");
  const [scanning, setScanning] = useState(false);
  const [feedback, setFeedback] = useState<CameraFeedback | null>(null);
  const q = useDebouncedValue(term.trim(), 250);
  const named = value.reduce((s, c) => s + c.quantity, 0);
  const room = wrong - named;
  const results = useQuery({ queryKey: ["parcel-scans", "variants", q], queryFn: () => scansApi.findShopVariants(q), enabled: room > 0 && q.length >= 2 });

  const add = (v: ShopVariantMatch) => {
    const at = value.findIndex((c) => c.variantId === v.variantId && !c.damaged);
    onChange(at >= 0 ? value.map((c, i) => (i === at ? { ...c, quantity: c.quantity + 1 } : c)) : [...value, { variantId: v.variantId, label: variantLabel(v), quantity: 1, damaged: false }]);
    setTerm("");
  };

  async function onScan(code: string) {
    setFeedback({ tone: "busy", text: "Looking it up…" });
    try {
      const { variants } = await scansApi.findShopVariants(code);
      if (variants.length !== 1) {
        setFeedback({ tone: "error", text: variants.length ? "That code matches several items — search instead" : `No item with code ${code}` });
        return;
      }
      add(variants[0]!);
      setScanning(false);
      setFeedback(null);
    } catch (err) {
      setFeedback({ tone: "error", text: getErrorMessage(err, "Couldn't look it up") });
    }
  }

  return (
    <div className="mt-2 space-y-2 rounded-xl bg-warning-soft/60 p-3" data-testid="came-instead">
      <p className="text-xs font-medium text-fg">
        What came back instead of {itemName}? <span className="font-normal text-fg-muted"><UiText>The ordered piece stays with the customer until it comes back.</UiText></span>
      </p>

      {value.length > 0 && (
        <ul className="space-y-1.5">
          {value.map((c, i) => (
            <li key={`${c.variantId}-${i}`} className="flex items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5 ring-1 ring-line-subtle">
              <span className="line-clamp-2 min-w-0 flex-1 break-words text-sm text-fg">
                {c.quantity > 1 && <span className="tabular-nums">{c.quantity} × </span>}
                {c.label}
              </span>
              <button
                type="button"
                aria-pressed={c.damaged}
                onClick={() => onChange(value.map((x, j) => (j === i ? { ...x, damaged: !x.damaged } : x)))}
                className={cn("min-h-[36px] shrink-0 rounded-full px-3 text-xs font-medium transition-colors", c.damaged ? "bg-danger-100 text-danger-fg" : "bg-accent/[0.05] text-fg-muted hover:text-fg")}
              >
                {c.damaged ? "Damaged" : "Sellable"}
              </button>
              <button
                type="button"
                onClick={() => onChange(value.filter((_, j) => j !== i))}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-fg-subtle hover:bg-accent/[0.05] hover:text-fg"
                aria-label={`Remove ${c.label}`}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {room > 0 ? (
        <div className="relative">
          <div className="flex items-center gap-2">
            <SearchInput value={term} onChange={setTerm} placeholder="Scan the sticker or search the item…" aria-label="Find what came back instead" wrapperClassName="min-w-0 flex-1" data-testid="came-instead-search" />
            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                setFeedback(null);
                setScanning(true);
              }}
              aria-label="Scan the item's sticker"
              title="Scan the item's sticker"
            >
              <ScanLine size={18} aria-hidden="true" />
            </Button>
          </div>
          {q.length >= 2 && (
            <ul role="listbox" aria-label="Items" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-line bg-surface py-1 shadow-float">
              {results.isLoading && <li className="px-3 py-2 text-sm text-fg-muted"><UiText>Searching…</UiText></li>}
              {results.isError && <li className="px-3 py-2 text-sm text-danger-fg"><UiText>Search failed — try again</UiText></li>}
              {results.data?.variants.length === 0 && <li className="px-3 py-2 text-sm text-fg-muted"><UiText>No item matches — if it isn&apos;t ours, describe it below</UiText></li>}
              {results.data?.variants.map((v) => (
                <li key={v.variantId} role="option" aria-selected={false}>
                  <button type="button" onClick={() => add(v)} className="w-full px-3 py-2 text-left text-sm hover:bg-accent/[0.04] focus-visible:bg-accent/[0.06] focus-visible:outline-none" data-testid="came-instead-option">
                    <span className="block text-fg">{[v.name, v.size, v.color].filter(Boolean).join(" · ")}</span>
                    <span className="font-mono text-xs text-fg-muted">{v.sku}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-xs text-fg-muted"><UiText>Every wrong piece is named.</UiText></p>
      )}

      {scanning && <CameraScanner title="Scan the item's sticker" feedback={feedback} onCode={(c) => void onScan(c)} onClose={() => setScanning(false)} />}
    </div>
  );
}
