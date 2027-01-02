"use client";

import { Check, Minus, MoreHorizontal, Plus } from "lucide-react";
import { needsRecount, type CountSessionLineView } from "@clothing-brand/shared";
import { useCountWords } from "./count-words";
import { ItemThumb } from "@/components/admin/stock/item-thumb";
import { cn } from "@/lib/utils";
import type { CountField } from "./use-count-ops";
import { useHoldRepeat } from "./use-hold-repeat";
import { UiText } from "@/components/ui/ui-text";

export interface LineFigures {
  good: number;
  damaged: number;
  counted: boolean;
}

/** A size or colour's own words ("M · Black"); "One size" when the product has none. */
export function variantWords(l: Pick<CountSessionLineView, "size" | "color">): string {
  const parts = [l.size, l.color].map((s) => s?.trim() ?? "").filter((s) => s && s !== "Standard");
  return parts.length ? parts.join(" · ") : "One size";
}

interface Props {
  productName: string;
  lines: CountSessionLineView[];
  figures: Map<string, LineFigures>;
  seesExpected: boolean;
  readOnly: boolean;
  highlight: string | null;
  needsReason: Set<string>;
  onChange: (variantId: string, field: CountField, change: { delta?: number; setTo?: number }) => void;
  onType: (line: CountSessionLineView) => void;
  onMore: (line: CountSessionLineView) => void;
  /** Active sizes of this product not on the count yet. */
  otherSizes?: number;
  onRestToZero?: () => void;
  onAddOtherSizes?: () => void;
}

/**
 * One product on the counting screen: its picture and name, then a row per size with big − and + either side of the
 * figure (tap the figure to type it). For the owner the books' figure sits under it, and a line far off asks for a second
 * look; a blind counter sees only what they counted.
 */
export function CountProductCard({ productName, lines, figures, seesExpected, readOnly, highlight, needsReason, onChange, onType, onMore, otherSizes = 0, onRestToZero, onAddOtherSizes }: Props) {
  const words = useCountWords();
  const first = lines[0]!;
  const fig = (l: CountSessionLineView) => figures.get(l.variantId) ?? { good: l.good, damaged: l.damaged, counted: l.counted };
  const countedLines = lines.filter((l) => fig(l).counted);
  const total = countedLines.reduce((s, l) => s + fig(l).good, 0);
  const left = lines.length - countedLines.length;
  return (
    <section className="ui-card overflow-hidden" aria-label={productName}>
      <header className="flex items-center gap-3 px-3.5 pb-2 pt-3">
        <ItemThumb imageUrl={first.imageUrl} name={productName} unit={first.unit} size="md" className="shrink-0" />
        <div className="min-w-0 flex-1">
          <h3 className="ui-subheading truncate">{productName}</h3>
          <p className="truncate text-xs text-fg-muted">
            {lines.length > 1 ? `${lines.length} sizes` : first.sku}
            {first.unit !== "pcs" && ` · in ${first.unit}`}
          </p>
        </div>
        {lines.length > 1 && countedLines.length > 0 && (
          <span className="shrink-0 text-right">
            <span className="block text-lg font-semibold tabular-nums leading-none text-fg">{total}</span>
            <span className="text-2xs text-fg-muted"><UiText>total</UiText></span>
          </span>
        )}
      </header>
      {!readOnly && (lines.length > 1 && left > 0 && countedLines.length > 0 || otherSizes > 0) && (
        <div className="flex flex-wrap gap-1.5 px-3.5 pb-2">
          {lines.length > 1 && left > 0 && countedLines.length > 0 && onRestToZero && (
            <button type="button" onClick={onRestToZero} className="h-8 rounded-full bg-accent/[0.05] px-3 text-xs font-medium text-fg active:scale-95">
              Rest are 0 ({left})
            </button>
          )}
          {otherSizes > 0 && onAddOtherSizes && (
            <button type="button" onClick={onAddOtherSizes} className="h-8 rounded-full bg-accent/[0.05] px-3 text-xs font-medium text-fg active:scale-95">
              + {otherSizes} more {otherSizes === 1 ? "size" : "sizes"}
            </button>
          )}
        </div>
      )}
      <ul className="divide-y divide-line-subtle">
        {lines.map((l) => {
          const f = figures.get(l.variantId) ?? { good: l.good, damaged: l.damaged, counted: l.counted };
          const diff = seesExpected && f.counted && l.expected !== null ? f.good - l.expected : null;
          const recount = !words.receipt && seesExpected && f.counted && l.expected !== null && needsRecount(f.good, l.expected);
          return (
            <li
              key={l.variantId}
              data-variant={l.variantId}
              className={cn("px-3.5 py-2.5 transition-colors duration-slow", highlight === l.variantId && "bg-accent/[0.06]", needsReason.has(l.variantId) && "bg-warning-soft")}
            >
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-sm font-medium text-fg">
                    {variantWords(l)}
                    {l.repeatShort && <span className="shrink-0 rounded-full bg-warning-soft px-1.5 py-px text-2xs font-medium text-warning-fg"><UiText>Often short</UiText></span>}
                  </p>
                  <p className="truncate text-xs tabular-nums text-fg-muted">
                    {seesExpected && l.expected !== null ? (
                      <>
                        {words.expected} {l.expected}
                        {l.onOrders ? ` · ${l.onOrders} in parcels` : ""}
                        {diff !== null && diff !== 0 && <span className={cn("ml-1.5 font-semibold", diff < 0 ? "text-danger-fg" : "text-success-fg")}>{diff > 0 ? `+${diff}` : diff}</span>}
                        {diff === 0 && <Check size={13} strokeWidth={2.5} className="ml-1 inline align-[-2px] text-success-fg" aria-label={words.receipt ? "as asked" : "matches the books"} />}
                      </>
                    ) : f.counted ? (
                      `Counted${l.countedBy.length > 1 ? ` by ${l.countedBy.join(" & ")}` : ""}`
                    ) : (
                      "Not counted yet"
                    )}
                    {f.damaged > 0 && <span className="ml-1.5 text-warning-fg">· {f.damaged} damaged</span>}
                    {l.previous !== null && <span className="ml-1.5">· was {l.previous}</span>}
                  </p>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => onMore(l)}
                    aria-label={`More for ${productName} ${variantWords(l)}`}
                    className="tap-target -mr-1 rounded-full p-1.5 text-fg-subtle transition-colors hover:bg-accent/[0.05] hover:text-fg"
                  >
                    <MoreHorizontal size={18} />
                  </button>
                )}
                <div className="flex shrink-0 items-center gap-1.5">
                  {!readOnly && (
                    <StepButton
                      onStep={() => onChange(l.variantId, "good", { delta: -l.step })}
                      disabled={f.good <= 0}
                      label={`Minus ${l.step}`}
                      className="border border-line-strong bg-surface text-fg"
                    >
                      <Minus size={18} />
                    </StepButton>
                  )}
                  <button
                    type="button"
                    onClick={() => !readOnly && onType(l)}
                    aria-label={`${variantWords(l)}: ${f.counted ? f.good : "not counted"}. Tap to type`}
                    className={cn(
                      "min-w-[3.25rem] rounded-xl px-1.5 py-1 text-center text-2xl font-semibold tabular-nums tracking-tight transition-colors",
                      f.counted ? "text-fg" : "text-fg-subtle",
                      !readOnly && "hover:bg-accent/[0.04]",
                    )}
                  >
                    {f.counted ? f.good : 0}
                  </button>
                  {!readOnly && (
                    <StepButton onStep={() => onChange(l.variantId, "good", { delta: l.step })} label={`Plus ${l.step}`} className="bg-accent text-accent-fg shadow-sm">
                      <Plus size={18} />
                    </StepButton>
                  )}
                </div>
              </div>
              {recount && !readOnly && <p className="mt-1.5 text-xs text-warning-fg"><UiText>Far from the books — count it once more to be sure.</UiText></p>}
              {needsReason.has(l.variantId) && <p className="mt-1.5 text-xs font-medium text-warning-fg"><UiText>Short — open ⋯ and say why before finishing.</UiText></p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** − / + that act once on a tap and keep going while held (a big pile without fifty taps). */
function StepButton({ onStep, disabled, label, className, children }: { onStep: () => void; disabled?: boolean; label: string; className: string; children: React.ReactNode }) {
  const hold = useHoldRepeat(onStep, { disabled });
  return (
    <button type="button" {...hold} aria-label={label} className={cn("flex h-11 w-11 touch-manipulation select-none items-center justify-center rounded-full transition-transform duration-fast active:scale-90 disabled:opacity-30", className)}>
      {children}
    </button>
  );
}
