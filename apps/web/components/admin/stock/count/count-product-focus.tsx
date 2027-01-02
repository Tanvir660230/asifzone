"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";
import type { CountSessionLineView } from "@clothing-brand/shared";
import { ItemThumb } from "@/components/admin/stock/item-thumb";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import type { LineFigures } from "./count-product-card";
import { NumberPad } from "./number-pad";
import type { CountField } from "./use-count-ops";
import { useHoldRepeat } from "./use-hold-repeat";
import { useCountWords } from "./count-words";
import { UiText } from "@/components/ui/ui-text";

export type FocusMode = "size" | "product";

/** Groups one product's lines for counting: by colour when it has several colours and several sizes, else one list. */
export function sizeGroups(lines: CountSessionLineView[]): Array<{ title: string | null; lines: CountSessionLineView[] }> {
  const colours = [...new Set(lines.map((l) => l.color?.trim() || ""))];
  const sizes = new Set(lines.map((l) => l.size?.trim() || ""));
  if (colours.length > 1 && sizes.size > 1) return colours.map((c) => ({ title: c || "Other", lines: lines.filter((l) => (l.color?.trim() || "") === c) }));
  return [{ title: null, lines }];
}
const sizeLabel = (l: CountSessionLineView, grouped: boolean) => {
  const parts = (grouped ? [l.size] : [l.size, l.color]).map((s) => s?.trim() ?? "").filter((s) => s && s !== "Standard");
  return parts.length ? parts.join(" · ") : "One size";
};

/**
 * Count product by product: one screen per product with every size (by colour when it has both) — − / + and a tap to
 * type each, "Rest are 0" for the sizes not on the shelf, an optional pile total that the sizes must add up to (a mixed
 * pile counted first, then split), the product's other sizes added in one tap, and a size that isn't in the catalogue
 * noted. Swipe between products.
 */
export function CountProductFocus({
  products,
  figures,
  seesExpected,
  startAt,
  otherSizes,
  onChange,
  onAddOtherSizes,
  onUnknownSize,
  onSwitchMode,
  onClose,
}: {
  products: Array<{ productId: string; lines: CountSessionLineView[] }>;
  figures: Map<string, LineFigures>;
  seesExpected: boolean;
  startAt: number;
  otherSizes: Record<string, number>;
  onChange: (variantId: string, field: CountField, change: { delta?: number; setTo?: number }) => void;
  onAddOtherSizes: (productId: string) => Promise<void>;
  onUnknownSize: (productName: string) => void;
  onSwitchMode: () => void;
  onClose: () => void;
}) {
  const [at, setAt] = useState(Math.min(Math.max(startAt, 0), Math.max(products.length - 1, 0)));
  const [typing, setTyping] = useState<CountSessionLineView | null>(null);
  const [pile, setPile] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const product = products[at];
  const figure = (l: CountSessionLineView) => figures.get(l.variantId) ?? { good: l.good, damaged: l.damaged, counted: l.counted };

  const go = (dir: 1 | -1) => setAt((i) => Math.min(Math.max(i + dir, 0), products.length - 1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing) return;
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const stats = useMemo(() => {
    if (!product) return { sum: 0, counted: 0, left: 0 };
    const fs = product.lines.map(figure);
    return { sum: fs.reduce((s, f) => s + (f.counted ? f.good : 0), 0), counted: fs.filter((f) => f.counted).length, left: fs.filter((f) => !f.counted).length };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- figure reads `figures`
  }, [product, figures]);
  const doneProducts = products.filter((p) => p.lines.every((l) => figure(l).counted)).length;

  if (!product || typeof document === "undefined") return null;
  const first = product.lines[0]!;
  const groups = sizeGroups(product.lines);
  const grouped = groups.length > 1;
  // A pile is counted per colour when the product has colours (the black pile alone), else for the whole product.
  const pileKey = (title: string | null) => `${product.productId}:${title ?? ""}`;
  const pileOf = (title: string | null) => {
    const v = pile[pileKey(title)] ?? "";
    return { value: v, n: /^\d+$/.test(v) ? Number(v) : null };
  };
  const setPileOf = (title: string | null, v: string) => setPile((p) => ({ ...p, [pileKey(title)]: v.replace(/\D/g, "") }));
  const sumOf = (ls: CountSessionLineView[]) => ls.reduce((s, l) => s + (figure(l).counted ? figure(l).good : 0), 0);
  const wholePile = grouped ? null : pileOf(null).n;
  const more = otherSizes[product.productId] ?? 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Count product by product"
      data-surface="admin"
      className="fixed inset-0 z-overlay flex flex-col bg-canvas pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
      onTouchStart={(e) => (touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY })}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start || typing) return;
        const dx = e.changedTouches[0]!.clientX - start.x;
        const dy = e.changedTouches[0]!.clientY - start.y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) go(dx < 0 ? 1 : -1);
      }}
    >
      <header className="space-y-3 px-4 pb-2 pt-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onClose} aria-label="Back to the list" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/[0.05] text-fg">
            <X size={20} />
          </button>
          <ModeToggle mode="product" onSwitch={onSwitchMode} />
          <span className="ml-auto shrink-0 text-sm font-medium tabular-nums text-fg-muted">
            {at + 1} / {products.length}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-accent/[0.07]">
          <div className="h-full rounded-full bg-accent transition-[width] duration-slow ease-smooth" style={{ width: `${products.length ? (doneProducts / products.length) * 100 : 0}%` }} />
        </div>
      </header>

      <main key={product.productId} className="ui-slide-from-right min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div className="flex items-center gap-3 py-2">
          <ItemThumb imageUrl={first.imageUrl} name={first.productName} unit={first.unit} size="lg" className="shrink-0" />
          <div className="min-w-0">
            <h2 className="ui-heading line-clamp-2 text-balance">{first.productName}</h2>
            <p className="text-sm text-fg-muted">
              {product.lines.length} {product.lines.length === 1 ? "size" : "sizes"}
              {first.categoryName ? ` · ${first.categoryName}` : ""}
            </p>
          </div>
        </div>

        {/* A mixed pile: count it whole first, then the sizes must add up (per colour when it has colours). */}
        {!grouped && product.lines.length > 1 && (
          <div className="mt-2 flex items-center gap-3 rounded-2xl bg-surface px-3.5 py-2.5 ring-1 ring-line-subtle">
            <label htmlFor={`pile-${product.productId}`} className="min-w-0 flex-1 text-sm text-fg">
              <UiText>Whole pile</UiText>
              <span className="block text-xs text-fg-muted"><UiText>Optional — count all sizes together first</UiText></span>
            </label>
            <PileInput id={`pile-${product.productId}`} value={pileOf(null).value} onChange={(v) => setPileOf(null, v)} />
          </div>
        )}

        <div className="mt-3 space-y-3">
          {groups.map((g) => (
            <section key={g.title ?? "all"} className="overflow-hidden rounded-2xl bg-surface ring-1 ring-line-subtle">
              {g.title && (
                <div className="flex items-center gap-3 border-b border-line-subtle px-3.5 py-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="ui-subheading truncate">{g.title}</h3>
                    <PileStatus sum={sumOf(g.lines)} pile={pileOf(g.title).n} />
                  </div>
                  <label className="sr-only" htmlFor={`pile-${pileKey(g.title)}`}>{g.title} pile</label>
                  <PileInput id={`pile-${pileKey(g.title)}`} value={pileOf(g.title).value} onChange={(v) => setPileOf(g.title, v)} placeholder="Pile" />
                </div>
              )}
              <ul className="divide-y divide-line-subtle">
                {g.lines.map((l) => (
                  <SizeRow key={l.variantId} line={l} label={sizeLabel(l, grouped)} f={figure(l)} seesExpected={seesExpected} onChange={onChange} onType={() => setTyping(l)} />
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {stats.left > 0 && (
            <button
              type="button"
              onClick={() => product.lines.filter((l) => !figure(l).counted).forEach((l) => onChange(l.variantId, "good", { setTo: 0 }))}
              className="h-10 rounded-full bg-accent/[0.05] px-4 text-sm font-medium text-fg active:scale-95"
            >
              Rest are 0 ({stats.left})
            </button>
          )}
          {more > 0 && (
            <button
              type="button"
              disabled={adding}
              onClick={async () => {
                setAdding(true);
                try {
                  await onAddOtherSizes(product.productId);
                } finally {
                  setAdding(false);
                }
              }}
              className="h-10 rounded-full bg-accent/[0.05] px-4 text-sm font-medium text-fg active:scale-95 disabled:opacity-50"
            >
              {adding ? "Adding…" : `Add the other ${more} ${more === 1 ? "size" : "sizes"}`}
            </button>
          )}
          <button type="button" onClick={() => onUnknownSize(first.productName)} className="h-10 rounded-full px-3 text-sm font-medium text-fg-muted underline-offset-2 hover:underline">
            <UiText>A size not listed?</UiText>
          </button>
        </div>
      </main>

      <footer className="space-y-2.5 border-t border-line-subtle bg-surface/90 px-4 pb-3 pt-2.5 backdrop-blur-sm">
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-fg-muted">
            {stats.counted} of {product.lines.length} sizes counted
          </span>
          <span className="tabular-nums">
            <span className="text-lg font-semibold text-fg">{stats.sum}</span>
            {wholePile !== null && (
              <span className={cn("ml-1.5 font-medium", wholePile === stats.sum ? "text-success-fg" : "text-warning-fg")}>
                {wholePile === stats.sum ? "= pile ✓" : `pile ${wholePile} · ${wholePile - stats.sum > 0 ? `${wholePile - stats.sum} to place` : `${stats.sum - wholePile} too many`}`}
              </span>
            )}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous product" className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/[0.05] text-fg disabled:opacity-30">
            <ChevronLeft size={22} />
          </button>
          <button type="button" onClick={() => (at === products.length - 1 ? onClose() : go(1))} className="h-12 flex-1 rounded-full bg-fg text-base font-semibold text-surface active:scale-[0.98]">
            {at === products.length - 1 ? "Done" : "Next product"}
          </button>
          <button type="button" onClick={() => go(1)} disabled={at === products.length - 1} aria-label="Skip to the next product" className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/[0.05] text-fg disabled:opacity-30">
            <ChevronRight size={22} />
          </button>
        </div>
      </footer>

      {typing && (
        <Modal open onClose={() => setTyping(null)} title={`${typing.productName} · ${sizeLabel(typing, false)}`} widthClassName="max-w-sm">
          <NumberPad
            current={figure(typing).good}
            unit={typing.unit}
            onCancel={() => setTyping(null)}
            onSave={(change) => {
              onChange(typing.variantId, "good", change);
              setTyping(null);
            }}
          />
        </Modal>
      )}
    </div>,
    document.body,
  );
}

function SizeRow({ line, label, f, seesExpected, onChange, onType }: { line: CountSessionLineView; label: string; f: LineFigures; seesExpected: boolean; onChange: (variantId: string, field: CountField, change: { delta?: number }) => void; onType: () => void }) {
  const words = useCountWords();
  const minus = useHoldRepeat(() => onChange(line.variantId, "good", { delta: -line.step }), { disabled: f.good <= 0, resetKey: line.variantId });
  const plus = useHoldRepeat(() => onChange(line.variantId, "good", { delta: line.step }), { resetKey: line.variantId });
  const diff = seesExpected && f.counted && line.expected !== null ? f.good - line.expected : null;
  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold text-fg">{label}</p>
        <p className="truncate text-xs tabular-nums text-fg-muted">
          {seesExpected && line.expected !== null ? `${words.expected} ${line.expected}` : f.counted ? "Counted" : "Not counted"}
          {diff !== null && diff !== 0 && <span className={cn("ml-1.5 font-semibold", diff < 0 ? "text-danger-fg" : "text-success-fg")}>{diff > 0 ? `+${diff}` : diff}</span>}
          {line.repeatShort && <span className="ml-1.5 text-warning-fg"><UiText>· often short</UiText></span>}
        </p>
      </div>
      <button type="button" {...minus} aria-label={`${label} minus ${line.step}`} className="flex h-12 w-12 shrink-0 touch-manipulation select-none items-center justify-center rounded-full border border-line-strong bg-surface text-fg active:scale-90 disabled:opacity-30">
        <Minus size={20} />
      </button>
      <button type="button" onClick={onType} aria-label={`${label}: ${f.counted ? f.good : "not counted"}. Tap to type`} className={cn("min-w-[3.5rem] rounded-xl py-1 text-center text-3xl font-semibold tabular-nums tracking-tight", f.counted ? "text-fg" : "text-fg-subtle")}>
        {f.counted ? f.good : 0}
      </button>
      <button type="button" {...plus} aria-label={`${label} plus ${line.step}`} className="flex h-12 w-12 shrink-0 touch-manipulation select-none items-center justify-center rounded-full bg-accent text-accent-fg shadow-sm active:scale-90">
        <Plus size={20} />
      </button>
    </li>
  );
}

/** Switch between counting size by size and product by product. */
export function ModeToggle({ mode, onSwitch }: { mode: FocusMode; onSwitch: () => void }) {
  return (
    <div role="radiogroup" aria-label="Count" className="flex rounded-full bg-accent/[0.05] p-1">
      {(["size", "product"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          onClick={() => mode !== m && onSwitch()}
          className={cn("h-8 rounded-full px-3 text-sm font-medium transition-colors", mode === m ? "bg-surface text-fg shadow-sm" : "text-fg-muted")}
        >
          {m === "size" ? "By size" : "By product"}
        </button>
      ))}
    </div>
  );
}

function PileInput({ id, value, onChange, placeholder = "—" }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <input
      id={id}
      inputMode="numeric"
      pattern="[0-9]*"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="ui-control h-11 w-20 shrink-0 text-center text-lg font-semibold tabular-nums"
    />
  );
}

/** One colour's sizes against its pile: matched, or how many are left to place / too many. */
function PileStatus({ sum, pile }: { sum: number; pile: number | null }) {
  if (pile === null) return <p className="text-xs tabular-nums text-fg-muted">{sum} counted</p>;
  return (
    <p className={cn("text-xs font-medium tabular-nums", pile === sum ? "text-success-fg" : "text-warning-fg")}>
      {pile === sum ? `${sum} = pile ✓` : `${sum} of pile ${pile} · ${pile - sum > 0 ? `${pile - sum} to place` : `${sum - pile} too many`}`}
    </p>
  );
}
