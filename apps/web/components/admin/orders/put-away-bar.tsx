"use client";

import { useState } from "react";
import { PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BulkReceiveDialog } from "./bulk-receive-dialog";
import { UiText } from "@/components/ui/ui-text";

/** The most parcels one bulk receive takes (bulkReceiveParcelsSchema). */
const MOST = 100;

/** To inspect: parcels scanned back whose pieces aren't in stock yet. Finishes the ones on this page together, without
 * selecting them first; the dialog's preview still leaves the doubtful ones for a person. */
export function PutAwayBar({ orderIds }: { orderIds: string[] }) {
  // Fixed when the dialog opens: received parcels leave the list, but the dialog stays to show what happened.
  const [receiving, setReceiving] = useState<string[] | null>(null);
  const ids = orderIds.slice(0, MOST);
  if (!ids.length && !receiving) return null;
  return (
    <>
      {ids.length > 0 && (
        <div className="ui-card mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid="put-away-bar">
          <div className="min-w-0 flex-1 basis-60 text-sm">
            <p className="font-medium text-fg"><UiText>Back in the shop, not in stock yet</UiText></p>
            <p className="mt-0.5 text-fg-muted"><UiText>Something damaged or missing? Open that order on its own.</UiText></p>
          </div>
          <Button onClick={() => setReceiving(ids)} className="min-h-[44px] max-sm:w-full" data-testid="put-away-all">
            <PackageCheck size={16} aria-hidden="true" /> {ids.length === 1 ? "Finish this parcel" : `Finish ${ids.length} parcels`}
          </Button>
        </div>
      )}
      <BulkReceiveDialog open={receiving !== null} orderIds={receiving ?? []} onClose={() => setReceiving(null)} onDone={() => {}} />
    </>
  );
}
