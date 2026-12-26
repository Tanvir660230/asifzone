"use client";

import { CANCEL_REASON_CHOICES, CANCEL_REASON_LABELS, cancelReasonNote, type CancelReason } from "@clothing-brand/shared";
import { cn } from "@/lib/utils";

const startsWith = (note: string, phrase: string) => note.trim().toLowerCase().startsWith(phrase.toLowerCase());

/** The reason a note begins with, when a chip wrote it. */
export function chosenCancelReason(note: string): CancelReason | null {
  return CANCEL_REASON_CHOICES.find((r) => startsWith(note, cancelReasonNote(r))) ?? null;
}

/** One tap writes a reason the Cancellations report understands; what staff typed stays after it. */
export function CancelReasonChips({ note, onChange }: { note: string; onChange: (note: string) => void }) {
  const chosen = chosenCancelReason(note);
  const pick = (reason: CancelReason) => {
    const phrase = cancelReasonNote(reason);
    const rest = (chosen ? note.trim().slice(cancelReasonNote(chosen).length) : note.trim()).replace(/^[:\s—-]+/, "");
    onChange(rest ? `${phrase}: ${rest}` : phrase);
  };
  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Common reasons" data-testid="cancel-reason-chips">
      {CANCEL_REASON_CHOICES.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={chosen === r}
          onClick={() => pick(r)}
          className={cn(
            "min-h-[44px] rounded-full border px-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:min-h-[36px]",
            chosen === r ? "border-accent bg-accent text-accent-fg" : "border-line-strong bg-surface text-fg hover:border-accent",
          )}
        >
          {CANCEL_REASON_LABELS[r]}
        </button>
      ))}
    </div>
  );
}
