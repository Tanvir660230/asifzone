"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatStoreDate } from "@/lib/format";

/** The shelf was counted after a returned parcel was scanned back: its pieces may already be in that count. Receiving them
 * as good would add them a second time, so the person says which it was. Nothing is preselected. */
export function CountedSinceQuestion({ at, parcels, value, onChange }: { at: string; parcels: number; value: boolean | null; onChange: (alreadyCounted: boolean) => void }) {
  const one = parcels === 1;
  const options = [
    { answer: true, label: "Yes, counted", testId: "already-counted-yes" },
    { answer: false, label: "No, add it", testId: "already-counted-no" },
  ];
  return (
    <Alert variant="warning" title={`${one ? "Was this parcel" : `Were these ${parcels} parcels`} in your stock count of ${formatStoreDate(at)}?`} className="mt-3">
      <p>{one ? "It was" : "They were"} already back in the shop that day. If the count included {one ? "it" : "them"}, stock stays as it is.</p>
      <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Already counted">
        {options.map((o) => (
          <Button key={o.testId} type="button" size="sm" className="min-h-[44px] flex-1 whitespace-nowrap" variant={value === o.answer ? "primary" : "outline"} aria-pressed={value === o.answer} onClick={() => onChange(o.answer)} data-testid={o.testId}>
            {o.label}
          </Button>
        ))}
      </div>
    </Alert>
  );
}
