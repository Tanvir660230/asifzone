"use client";

import { useId } from "react";
import { Check } from "lucide-react";
import { formatStoreDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/** The shelf was counted after a returned parcel was scanned back: its pieces may already be in that count. Receiving them
 * as good would add them a second time, so the person says which it was. Nothing is preselected; each answer says what it
 * does to stock. `units` = the good pieces of the counted items. */
export function CountedSinceQuestion({ at, parcels, units, value, onChange, className }: { at: string; parcels: number; units: number; value: boolean | null; onChange: (alreadyCounted: boolean) => void; className?: string }) {
  const titleId = useId();
  const one = parcels === 1;
  const options = [
    { answer: true, label: "Counted", effect: "Adds nothing", testId: "already-counted-yes" },
    { answer: false, label: "Not counted", effect: `Adds ${units} to stock`, testId: "already-counted-no" },
  ];
  return (
    <div role="group" aria-labelledby={titleId} className={cn("ui-inset bg-surface p-3.5", className)} data-testid="counted-since-question">
      <p id={titleId} className="text-balance text-sm font-semibold text-fg">
        {one ? "Was this parcel" : `Were these ${parcels} parcels`} in your stock count of <span className="whitespace-nowrap">{formatStoreDate(at)}</span>?
      </p>
      <p className="mt-0.5 text-xs text-fg-muted">{one ? "It was" : "They were"} already back in the shop when you counted.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {options.map((o) => {
          const picked = value === o.answer;
          return (
            <button
              key={o.testId}
              type="button"
              aria-pressed={picked}
              onClick={() => onChange(o.answer)}
              data-testid={o.testId}
              className={cn(
                "relative min-h-[56px] rounded-xl border px-3 py-2.5 text-left transition-colors duration-fast",
                picked ? "border-accent bg-accent/[0.06]" : "border-line-strong bg-surface hover:border-accent",
              )}
            >
              <span className="block text-sm font-medium text-fg">{o.label}</span>
              <span className="block text-xs text-fg-muted">{o.effect}</span>
              {picked && <Check size={14} className="absolute right-2.5 top-3 text-accent" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
