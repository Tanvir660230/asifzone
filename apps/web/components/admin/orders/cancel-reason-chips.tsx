"use client";

import { cancelNoteFor, pickedCancelReason, type StaffReason } from "@clothing-brand/shared";
import { useStaffReasons } from "@/hooks/use-staff-reasons";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/** One tap writes a reason the Cancellations report understands; what staff typed stays after it. */
export function CancelReasonChips({ note, onChange }: { note: string; onChange: (note: string) => void }) {
  const reasons = useStaffReasons("cancel");
  const chosen = pickedCancelReason(note, reasons);
  const pick = (reason: StaffReason) => {
    const phrase = cancelNoteFor(reason);
    const rest = (chosen ? note.trim().slice(cancelNoteFor(chosen).length) : note.trim()).replace(/^[:\s—-]+/, "");
    onChange(rest ? `${phrase}: ${rest}` : phrase);
  };
  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Common reasons" data-testid="cancel-reason-chips">
      {reasons.map((r) => (
        <button
          key={r.id}
          type="button"
          aria-pressed={chosen?.id === r.id}
          onClick={() => pick(r)}
          className={cn(
            "min-h-[44px] break-words rounded-full border px-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:min-h-[36px]",
            chosen?.id === r.id ? "border-accent bg-accent text-accent-fg" : "border-line-strong bg-surface text-fg hover:border-accent",
          )}
        >
          <UiText>{r.label}</UiText>
        </button>
      ))}
    </div>
  );
}
