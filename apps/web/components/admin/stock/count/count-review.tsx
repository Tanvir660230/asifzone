"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { CountSessionView } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import { finalizeCountSession } from "@/lib/api/stock-count";
import { cn } from "@/lib/utils";
import { variantWords, type LineFigures } from "./count-product-card";
import { OVER_REASONS, SHORT_REASONS } from "./count-line-sheet";

const reasonWord = (r: string | null) => [...SHORT_REASONS, ...OVER_REASONS].find((o) => o.value === r)?.label ?? null;

/**
 * Before the count is final (owner or manager): what was counted against the books, item by item, the shortfalls with
 * their reasons, and what is left uncounted (a full count must have everything). Final books it — a loss over the limit
 * still waits for the owner's approval as before.
 */
export function CountReview({
  session,
  figures,
  pending,
  onClose,
  onNeedsReason,
  onFinal,
}: {
  session: CountSessionView;
  figures: Map<string, LineFigures>;
  pending: number;
  onClose: () => void;
  onNeedsReason: (variantIds: string[]) => void;
  onFinal: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const rows = session.linesView.map((l) => {
    const f = figures.get(l.variantId) ?? { good: l.good, damaged: l.damaged, counted: l.counted };
    return { l, f, diff: f.counted && l.expected !== null ? f.good - l.expected : null };
  });
  const counted = rows.filter((r) => r.f.counted);
  const uncounted = rows.filter((r) => !r.f.counted);
  const differ = counted.filter((r) => r.diff !== null && r.diff !== 0).sort((a, b) => (a.diff ?? 0) - (b.diff ?? 0));
  const shortNoReason = differ.filter((r) => (r.diff ?? 0) < 0 && !r.l.reason && r.f.damaged === 0);
  const fullMissing = session.kind === "FULL" && uncounted.length > 0;

  const finalize = useMutation({
    mutationFn: () => finalizeCountSession(session.id),
    onSuccess: (r) => {
      const waiting = r.lines.filter((l) => l.outcome === "WAITING").length;
      toast.success(`Count is final · ${r.lines.filter((l) => l.outcome === "BOOKED").length} items corrected${waiting ? ` · ${waiting} waiting for approval` : ""}`);
      onFinal();
    },
    onError: (err) => {
      const details = err instanceof ApiError ? (err.details as { code?: string; variantIds?: string[] } | undefined) : undefined;
      if (details?.code === "COUNT_REASON" && details.variantIds?.length) {
        toast.warning("Some items are short without a reason — they are marked on the list.");
        onNeedsReason(details.variantIds);
        return;
      }
      toast.error(getErrorMessage(err, "Couldn't finish the count"));
      setConfirming(false);
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Review the count"
      description={`${counted.length} of ${session.linesView.length} counted · ${differ.length} differ${uncounted.length && session.kind !== "FULL" ? ` · ${uncounted.length} not counted stay as they are` : ""}`}
      widthClassName="max-w-lg"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Keep counting
          </Button>
          {confirming ? (
            <Button loading={finalize.isPending} onClick={() => finalize.mutate()} disabled={pending > 0}>
              {pending > 0 ? `Saving ${pending} taps…` : "Yes, make it final"}
            </Button>
          ) : (
            <Button onClick={() => (shortNoReason.length ? onNeedsReason(shortNoReason.map((r) => r.l.variantId)) : setConfirming(true))} disabled={fullMissing || counted.length === 0}>
              {shortNoReason.length ? `Give ${shortNoReason.length} reason${shortNoReason.length === 1 ? "" : "s"}` : "Make final"}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {fullMissing && (
          <p className="rounded-xl bg-warning-50 px-3 py-2 text-sm text-warning-700">
            A full count has every item — {uncounted.length} not counted yet. Enter 0 for what isn&apos;t there.
          </p>
        )}
        {confirming && (
          <p className="rounded-xl bg-ink-900/[0.04] px-3 py-2 text-sm text-fg">
            Stock and the books change now, with today&apos;s date. Sales and parcels since each item was counted are carried over. A loss over the limit waits for the owner.
          </p>
        )}
        {differ.length === 0 ? (
          <p className="text-sm text-fg-muted">Everything counted matches the books.</p>
        ) : (
          <ul className="divide-y divide-line-subtle overflow-hidden rounded-xl border border-line-subtle">
            {differ.map(({ l, f, diff }) => (
              <li key={l.variantId} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg">{l.productName}</p>
                  <p className="truncate text-xs text-fg-muted">
                    {variantWords(l)} · counted {f.good}, books {l.expected}
                    {f.damaged > 0 && ` · ${f.damaged} damaged`}
                    {reasonWord(l.reason) && ` · ${reasonWord(l.reason)}`}
                  </p>
                </div>
                <span className={cn("shrink-0 text-base font-semibold tabular-nums", (diff ?? 0) < 0 ? "text-danger-600" : "text-success-700")}>{(diff ?? 0) > 0 ? `+${diff}` : diff}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
