"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { CountSessionLineView, StockCountReason } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { variantWords, type LineFigures } from "./count-product-card";

export const SHORT_REASONS: Array<{ value: StockCountReason; label: string }> = [
  { value: "DAMAGED", label: "Damaged" },
  { value: "LOST", label: "Lost" },
  { value: "SAMPLE", label: "Given as samples" },
  { value: "COUNT_FIX", label: "Miscounted before" },
];
export const OVER_REASONS: Array<{ value: StockCountReason; label: string }> = [
  { value: "FOUND", label: "Found" },
  { value: "COUNT_FIX", label: "Miscounted before" },
];

/** Typing a figure: a big number pad field, opened by tapping the figure. */
export function TypeSheet({ line, figures, onClose, onSave }: { line: CountSessionLineView | null; figures: LineFigures | null; onClose: () => void; onSave: (value: number) => void }) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!line) return;
    setValue(figures?.counted ? String(figures.good) : "");
    setTimeout(() => ref.current?.select(), 50);
  }, [line, figures]);
  if (!line) return null;
  const n = /^\d+$/.test(value.trim()) ? Number(value.trim()) : null;
  return (
    <Modal open onClose={onClose} title={`${line.productName} · ${variantWords(line)}`} description={`How many are on the shelf${line.unit !== "pcs" ? ` (${line.unit})` : ""}?`} widthClassName="max-w-sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (n === null) return;
          onSave(n);
        }}
        className="space-y-4"
      >
        <Input
          ref={ref}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          aria-label="Counted"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
          className="h-16 text-center text-3xl font-semibold tabular-nums"
        />
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={n === null}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Everything else about one line: damaged pieces, why it differs, a note, where it was, or taking it off the count. */
export function LineSheet({
  line,
  figures,
  seesExpected,
  onClose,
  onDamaged,
  onSave,
  onRemove,
}: {
  line: CountSessionLineView | null;
  figures: LineFigures | null;
  seesExpected: boolean;
  onClose: () => void;
  onDamaged: (change: { delta: number }) => void;
  onSave: (input: { reason: StockCountReason | null; note: string | null; location: string | null }) => Promise<void>;
  onRemove: () => void;
}) {
  const [reason, setReason] = useState<StockCountReason | "">("");
  const [note, setNote] = useState("");
  const [location, setLocation] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!line) return;
    setReason(line.reason ?? "");
    setNote(line.note ?? "");
    setLocation(line.location ?? "");
  }, [line]);
  if (!line) return null;
  const f = figures ?? { good: line.good, damaged: line.damaged, counted: line.counted };
  const diff = seesExpected && f.counted && line.expected !== null ? f.good - line.expected : null;
  const options = diff !== null && diff > 0 ? OVER_REASONS : SHORT_REASONS;

  return (
    <Modal
      open
      onClose={onClose}
      title={`${line.productName} · ${variantWords(line)}`}
      description={diff !== null ? (diff === 0 ? "Matches the books." : diff < 0 ? `${-diff} short of the books.` : `${diff} more than the books.`) : undefined}
      widthClassName="max-w-md"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!f.counted && (
            <Button variant="ghost" className="mr-auto text-danger-700" onClick={onRemove}>
              Take off this count
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave({ reason: reason || null, note: note.trim() || null, location: location.trim() || null });
              } finally {
                setSaving(false);
              }
            }}
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-ink-900/[0.035] px-3 py-2.5">
          <div>
            <p className="text-sm font-medium text-fg">Damaged on the shelf</p>
            <p className="text-xs text-fg-muted">Not sellable — kept out of stock at the final.</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="One less damaged"
              disabled={f.damaged <= 0}
              onClick={() => onDamaged({ delta: -1 })}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-line-strong bg-surface disabled:opacity-30"
            >
              <Minus size={16} />
            </button>
            <span className="min-w-[2rem] text-center text-xl font-semibold tabular-nums">{f.damaged}</span>
            <button type="button" aria-label="One more damaged" onClick={() => onDamaged({ delta: 1 })} className="flex h-10 w-10 items-center justify-center rounded-full border border-line-strong bg-surface">
              <Plus size={16} />
            </button>
          </div>
        </div>
        {(diff === null || diff !== 0) && (
          <Field htmlFor="count-reason" label="Why it differs" hint={seesExpected ? "Needed for a shortfall before the count is final." : "If you know why it might differ."}>
            <Select id="count-reason" value={reason} onChange={(e) => setReason(e.target.value as StockCountReason | "")}>
              <option value="">—</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field htmlFor="count-note" label="Note">
          <Input id="count-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. two with torn packets" maxLength={300} />
        </Field>
        <Field htmlFor="count-location" label="Where" hint="Optional — shop, store room, top shelf…">
          <Input id="count-location" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={60} />
        </Field>
      </div>
    </Modal>
  );
}
