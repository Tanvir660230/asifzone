"use client";

import { useEffect, useState } from "react";
import { Delete } from "lucide-react";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";

export type PadMode = "set" | "add";

/**
 * A calculator-size number pad for counting with one thumb (the phone keyboard is small and covers the screen): Set types
 * what is on the shelf, Add types what you just found on top of what is counted. Enter saves.
 */
export function NumberPad({ current, unit, onSave, onCancel, autoFocusMode = "set" }: { current: number; unit: string; onSave: (change: { setTo?: number; delta?: number }) => void; onCancel?: () => void; autoFocusMode?: PadMode }) {
  const say = useUiWords();
  const [mode, setMode] = useState<PadMode>(autoFocusMode);
  const [digits, setDigits] = useState("");
  useEffect(() => setDigits(""), [current, mode]);
  const n = digits ? Number(digits) : null;
  const press = (d: string) => setDigits((s) => (s.length >= 7 ? s : s === "0" ? d : s + d));
  const save = () => {
    if (n === null) return;
    onSave(mode === "set" ? { setTo: n } : { delta: n });
    setDigits("");
  };

  // A hardware keyboard works too (a tablet at the counter).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") setDigits((s) => s.slice(0, -1));
      else if (e.key === "Enter") save();
      else if (e.key === "Escape") onCancel?.();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const preview = n === null ? null : mode === "set" ? n : current + n;
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label={say("Type")} className="grid grid-cols-2 gap-1 rounded-full bg-accent/[0.05] p-1">
        {(["set", "add"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            className={cn("h-9 rounded-full text-sm font-medium transition-colors", mode === m ? "bg-surface text-fg shadow-sm" : "text-fg-muted")}
          >
            <UiText>{m === "set" ? "Set total" : "Add more"}</UiText>
          </button>
        ))}
      </div>
      <div className="flex h-16 items-baseline justify-center gap-2 rounded-2xl bg-accent/[0.035]" aria-live="polite">
        <span className={cn("text-4xl font-semibold tabular-nums tracking-tight", n === null ? "text-fg-subtle" : "text-fg")}>
          {mode === "add" && n !== null ? "+" : ""}
          {n ?? (mode === "set" ? current : 0)}
        </span>
        {preview !== null && mode === "add" && <span className="text-sm tabular-nums text-fg-muted">= {preview}</span>}
        {unit !== "pcs" && <span className="text-sm text-fg-muted">{unit}</span>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <PadKey key={d} onPress={() => press(d)}>
            {d}
          </PadKey>
        ))}
        <PadKey onPress={() => setDigits((s) => s.slice(0, -1))} label="Delete">
          <Delete size={22} />
        </PadKey>
        <PadKey onPress={() => press("0")}>0</PadKey>
        <button
          type="button"
          onClick={save}
          disabled={n === null}
          className="h-14 rounded-2xl bg-accent text-base font-semibold text-accent-fg transition-transform duration-fast active:scale-95 disabled:opacity-40"
        >
          <UiText>{mode === "set" ? "Set" : "Add"}</UiText>
        </button>
      </div>
    </div>
  );
}

function PadKey({ children, onPress, label }: { children: React.ReactNode; onPress: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onPress}
      className="flex h-14 items-center justify-center rounded-2xl bg-accent/[0.05] text-2xl font-medium tabular-nums text-fg transition-[transform,background-color] duration-fast hover:bg-accent/[0.08] active:scale-95"
    >
      {children}
    </button>
  );
}
