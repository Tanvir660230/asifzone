"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";
import { needsRecount, type CountSessionLineView } from "@clothing-brand/shared";
import { useCountWords } from "./count-words";
import { ItemThumb } from "@/components/admin/stock/item-thumb";
import { cn } from "@/lib/utils";
import { variantWords, type LineFigures } from "./count-product-card";
import { NumberPad } from "./number-pad";
import type { CountField } from "./use-count-ops";
import { useHoldRepeat } from "./use-hold-repeat";
import { ModeToggle } from "./count-product-focus";
import { UiText } from "@/components/ui/ui-text";

/**
 * Count one by one: a whole screen for one item — its photo, the size in large type, one huge figure, big − / +, +5 / +10,
 * "None here" and the number pad. Swipe (or the arrows) to move; setting a figure moves on by itself, so a shelf is
 * counted without scrolling. Starts at the first item not counted yet.
 */
export function CountFocus({
  lines,
  figures,
  seesExpected,
  startAt,
  onChange,
  onSwitchMode,
  onClose,
}: {
  lines: CountSessionLineView[];
  figures: Map<string, LineFigures>;
  seesExpected: boolean;
  startAt: number;
  onChange: (variantId: string, field: CountField, change: { delta?: number; setTo?: number }) => void;
  onSwitchMode: () => void;
  onClose: () => void;
}) {
  const [at, setAt] = useState(Math.min(Math.max(startAt, 0), Math.max(lines.length - 1, 0)));
  const [pad, setPad] = useState(false);
  const [slide, setSlide] = useState<"left" | "right" | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const line = lines[at];
  const f = line ? (figures.get(line.variantId) ?? { good: line.good, damaged: line.damaged, counted: line.counted }) : null;

  const go = (dir: 1 | -1) => {
    setAt((i) => {
      const next = Math.min(Math.max(i + dir, 0), lines.length - 1);
      if (next !== i) setSlide(dir === 1 ? "left" : "right");
      return next;
    });
    setPad(false);
  };
  // After a typed total or "None here", move to the next item a beat later (the figure is seen first).
  const advanceSoon = () => setTimeout(() => go(1), 450);

  useEffect(() => {
    if (!slide) return;
    const t = setTimeout(() => setSlide(null), 220);
    return () => clearTimeout(t);
  }, [slide, at]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (pad) return;
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const minus = useHoldRepeat(() => line && onChange(line.variantId, "good", { delta: -line.step }), { disabled: !f || f.good <= 0, resetKey: line?.variantId });
  const plus = useHoldRepeat(() => line && onChange(line.variantId, "good", { delta: line.step }), { resetKey: line?.variantId });

  const words = useCountWords();
  if (!line || !f || typeof document === "undefined") return null;
  const expected = seesExpected ? line.expected : null;
  const diff = expected !== null && f.counted ? f.good - expected : null;
  const recount = !words.receipt && expected !== null && f.counted && needsRecount(f.good, expected);
  const counted = lines.filter((l) => (figures.get(l.variantId) ?? l).counted).length;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Count one by one"
      data-surface="admin"
      className="fixed inset-0 z-overlay flex flex-col bg-canvas pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
      onTouchStart={(e) => (touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY })}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start || pad) return;
        const dx = e.changedTouches[0]!.clientX - start.x;
        const dy = e.changedTouches[0]!.clientY - start.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
      }}
    >
      <header className="flex items-center gap-3 px-4 py-3">
        <button type="button" onClick={onClose} aria-label="Back to the list" className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/[0.05] text-fg">
          <X size={20} />
        </button>
        <ModeToggle mode="size" onSwitch={onSwitchMode} />
        <span className="ml-auto shrink-0 text-sm font-medium tabular-nums text-fg-muted">
          {at + 1} / {lines.length}
        </span>
      </header>
      <div className="px-4">
        <div className="h-1.5 overflow-hidden rounded-full bg-accent/[0.07]">
          <div className="h-full rounded-full bg-accent transition-[width] duration-slow ease-smooth" style={{ width: `${lines.length ? (counted / lines.length) * 100 : 0}%` }} />
        </div>
      </div>

      <main
        className={cn(
          "flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-5 text-center transition-[transform,opacity] duration-base ease-smooth",
          slide === "left" && "ui-slide-from-right",
          slide === "right" && "ui-slide-from-left",
        )}
        key={line.variantId}
      >
        <ItemThumb imageUrl={line.imageUrl} name={line.productName} unit={line.unit} size="xl" className="mt-2" />
        <h2 className="mt-4 line-clamp-2 text-balance text-xl font-semibold leading-snug tracking-tight text-fg">{line.productName}</h2>
        <p className="mt-1 text-base font-medium text-fg">{variantWords(line)}</p>
        <p className="text-xs text-fg-muted">{line.sku}{line.categoryName ? ` · ${line.categoryName}` : ""}</p>
        {line.repeatShort && <p className="mt-2 rounded-full bg-warning-soft px-3 py-1 text-xs font-medium text-warning-fg"><UiText>Often short — count carefully</UiText></p>}

        {pad ? (
          <div className="mt-5 w-full max-w-xs">
            <NumberPad
              current={f.good}
              unit={line.unit}
              onCancel={() => setPad(false)}
              onSave={(change) => {
                onChange(line.variantId, "good", change);
                setPad(false);
                if (change.setTo !== undefined) advanceSoon();
              }}
            />
          </div>
        ) : (
          <>
            <button type="button" onClick={() => setPad(true)} className="mt-6 rounded-3xl px-6 py-1 max-sm:px-4" aria-label={`Counted ${f.counted ? f.good : "nothing yet"}. Tap to type`}>
              <span className={cn("block text-7xl font-semibold tabular-nums leading-none tracking-tight", f.counted ? "text-fg" : "text-fg-subtle")}>{f.counted ? f.good : 0}</span>
              <span className="mt-2 block text-xs text-fg-muted">{line.unit === "pcs" ? "tap to type" : `${line.unit} · tap to type`}</span>
            </button>
            <p className="mt-2 h-5 text-sm tabular-nums">
              {expected !== null && (
                <span className="text-fg-muted">
                  {words.expected} {expected}
                  {diff !== null && diff !== 0 && <span className={cn("ml-1.5 font-semibold", diff < 0 ? "text-danger-fg" : "text-success-fg")}>{diff > 0 ? `+${diff}` : diff}</span>}
                </span>
              )}
            </p>
            {recount && <p className="text-xs text-warning-fg"><UiText>Far from the books — count it once more.</UiText></p>}
          </>
        )}
      </main>

      {!pad && (
        <footer className="space-y-3 px-5 pb-4 pt-2">
          <div className="flex items-center justify-center gap-6 max-sm:gap-4">
            <button
              type="button"
              {...minus}
              aria-label={`Minus ${line.step}`}
              className="flex h-20 w-20 items-center justify-center rounded-full border border-line-strong bg-surface text-fg shadow-sm transition-transform duration-fast active:scale-90 disabled:opacity-30"
            >
              <Minus size={30} />
            </button>
            <button
              type="button"
              {...plus}
              aria-label={`Plus ${line.step}`}
              className="flex h-24 w-24 items-center justify-center rounded-full bg-accent text-accent-fg shadow-float transition-transform duration-fast active:scale-90"
            >
              <Plus size={36} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[5, 10].map((n) => (
              <button key={n} type="button" onClick={() => onChange(line.variantId, "good", { delta: n * line.step })} className="h-11 rounded-full bg-accent/[0.05] text-sm font-semibold tabular-nums text-fg active:scale-95">
                +{n * line.step}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                onChange(line.variantId, "good", { setTo: 0 });
                advanceSoon();
              }}
              className="h-11 rounded-full bg-accent/[0.05] text-sm font-medium text-fg active:scale-95"
            >
              <UiText>None here</UiText>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous item" className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/[0.05] text-fg disabled:opacity-30">
              <ChevronLeft size={22} />
            </button>
            <button type="button" onClick={() => (at === lines.length - 1 ? onClose() : go(1))} className="h-12 flex-1 rounded-full bg-fg text-base font-semibold text-surface active:scale-[0.98]">
              {at === lines.length - 1 ? "Done" : "Next item"}
            </button>
            <button type="button" onClick={() => go(1)} disabled={at === lines.length - 1} aria-label="Skip to the next item" className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/[0.05] text-fg disabled:opacity-30">
              <ChevronRight size={22} />
            </button>
          </div>
        </footer>
      )}
    </div>,
    document.body,
  );
}
