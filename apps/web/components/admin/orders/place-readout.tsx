"use client";

import { AlertTriangle, CheckCircle2, MapPin } from "lucide-react";
import type { AddressAutofill, Place } from "@/lib/admin/address-autofill";

/**
 * Under the District / Thana pickers of a staff order form: says when they were filled from the written address, asks
 * "which one?" when the address names a thana several districts share, and points out a pick the address contradicts —
 * each with a one-tap fix. Nothing when there is nothing to say.
 */
export function PlaceReadout({ read, onPick }: { read: AddressAutofill | null; onPick: (place: Place) => void }) {
  if (!read) return null;
  const { auto, place, choices, conflict } = read;

  if (conflict) {
    const written = conflict.area ? `${conflict.area}, ${conflict.district}` : conflict.district;
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-700 sm:col-span-2" role="status" data-testid="place-conflict">
        <span className="flex min-w-0 items-center gap-1.5">
          <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
          The address says {written}.
        </span>
        <button
          type="button"
          className="inline-flex min-h-9 items-center font-medium text-ink-900 underline-offset-2 hover:underline"
          onClick={() => onPick({ district: conflict.district, area: conflict.area ?? "" })}
        >
          Use {written}
        </button>
      </div>
    );
  }

  if (choices.length) {
    const sameName = new Set(choices.map((c) => c.area.replace(/\s+(East|West|North|South)$/, ""))).size === 1;
    return (
      <div className="sm:col-span-2" role="status" data-testid="place-choices">
        <p className="flex items-center gap-1.5 text-sm text-ink-700">
          <MapPin size={14} className="shrink-0 text-ink-400" aria-hidden="true" />
          {sameName ? `Which ${choices[0]!.area.replace(/\s+(East|West|North|South)$/, "")}?` : "Which thana?"}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {choices.map((c) => (
            <button
              key={`${c.area}|${c.district}`}
              type="button"
              onClick={() => onPick(c)}
              className="inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-medium text-ink-700 ring-1 ring-inset ring-line transition-colors duration-fast ease-smooth hover:bg-ink-900/[0.03] hover:text-ink-900 hover:ring-line-strong"
            >
              {c.area}, {c.district}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (auto.district || auto.area) {
    const filled = auto.area ? `${place.area}, ${place.district}` : place.district;
    return (
      <p className="flex items-center gap-1.5 text-xs text-success-700 sm:col-span-2" role="status" data-testid="place-from-address">
        <CheckCircle2 size={13} className="shrink-0" aria-hidden="true" />
        {filled} — taken from the address{auto.area ? "" : ". Pick the thana if you know it."}
      </p>
    );
  }
  return null;
}
