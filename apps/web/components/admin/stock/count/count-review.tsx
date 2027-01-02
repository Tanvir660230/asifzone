"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CountSessionView, StockCountReason } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import { countKeys, finalizeCountSession, updateCountLine } from "@/lib/api/stock-count";
import { formatPriceWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { variantWords, type LineFigures } from "./count-product-card";
import { OVER_REASONS, SHORT_REASONS } from "./count-line-sheet";
import { UiText } from "@/components/ui/ui-text";

const reasonWord = (r: string | null) => [...SHORT_REASONS, ...OVER_REASONS].find((o) => o.value === r)?.label ?? null;

/**
 * Before the count is final (owner or manager): what was counted against the books, item by item, the shortfalls with
 * their reasons, and what is left uncounted (a full count must have everything). Final books it — a loss over the limit
 * still waits for the owner's approval as before.
 *
 * Reasons are given right here (owner 2026-12-02: "I counted but couldn't save" — the Give-reasons button sent people off
 * to another tab to hunt for the lines): each short line carries its reason buttons, and one row gives every short line
 * the same reason at once.
 */
export function CountReview({
  session,
  figures,
  pending,
  onClose,
  onNeedsReason,
  onRestToZero,
  onFinal,
}: {
  session: CountSessionView;
  figures: Map<string, LineFigures>;
  pending: number;
  onClose: () => void;
  onNeedsReason: (variantIds: string[]) => void;
  onRestToZero: (productId: string) => void;
  onFinal: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const qc = useQueryClient();
  // reasons picked here, shown at once while they save
  const [picked, setPicked] = useState<Map<string, StockCountReason>>(new Map());
  const saveReasons = useMutation({
    mutationFn: async (v: { variantIds: string[]; reason: StockCountReason }) => {
      for (const id of v.variantIds) await updateCountLine(session.id, id, { reason: v.reason });
    },
    onMutate: (v) => setPicked((m) => new Map([...m, ...v.variantIds.map((id) => [id, v.reason] as const)])),
    onSuccess: () => void qc.invalidateQueries({ queryKey: countKeys.one(session.id) }),
    onError: (err, v) => {
      setPicked((m) => {
        const next = new Map(m);
        for (const id of v.variantIds) next.delete(id);
        return next;
      });
      toast.error(getErrorMessage(err, "Couldn't save the reason"));
    },
  });
  const rows = session.linesView.map((line) => {
    const l = picked.has(line.variantId) ? { ...line, reason: picked.get(line.variantId)! } : line;
    const f = figures.get(l.variantId) ?? { good: l.good, damaged: l.damaged, counted: l.counted };
    return { l, f, diff: f.counted && l.expected !== null ? f.good - l.expected : null };
  });
  const counted = rows.filter((r) => r.f.counted);
  const uncounted = rows.filter((r) => !r.f.counted);
  const differ = counted.filter((r) => r.diff !== null && r.diff !== 0).sort((a, b) => (a.diff ?? 0) - (b.diff ?? 0));
  const LOSS = new Set(["DAMAGED", "LOST", "SAMPLE"]);
  // A shortfall needs a reason unless damaged pieces cover all of it; a line over the books can't carry a loss reason.
  const shortNoReason = differ.filter((r) => ((r.diff ?? 0) < 0 && !r.l.reason && -(r.diff ?? 0) > r.f.damaged) || ((r.diff ?? 0) > 0 && r.l.reason !== null && LOSS.has(r.l.reason)));
  const needIds = new Set(shortNoReason.map((r) => r.l.variantId));
  const shortIds = differ.filter((r) => (r.diff ?? 0) < 0).map((r) => r.l.variantId);
  const fullMissing = session.kind === "FULL" && uncounted.length > 0;
  // A product with some sizes counted and others not: the rest keep their old figure unless they are set to 0.
  const partial = [...new Set(counted.map((r) => r.l.productId))]
    .map((productId) => ({ productId, name: rows.find((r) => r.l.productId === productId)!.l.productName, left: uncounted.filter((r) => r.l.productId === productId).length }))
    .filter((p) => p.left > 0);
  // What the differences are worth at the average cost (owner / costs viewers only).
  const lossValue = differ.reduce((s, r) => s + ((r.diff ?? 0) < 0 && r.l.unitCost !== null ? -(r.diff ?? 0) * r.l.unitCost : 0), 0);
  const gainValue = differ.reduce((s, r) => s + ((r.diff ?? 0) > 0 && r.l.unitCost !== null ? (r.diff ?? 0) * r.l.unitCost : 0), 0);
  const unpriced = differ.filter((r) => r.l.unitCost === null).length;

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
            <Button onClick={() => setConfirming(true)} disabled={fullMissing || counted.length === 0 || shortNoReason.length > 0 || saveReasons.isPending} data-testid="count-review-final">
              {shortNoReason.length ? `${shortNoReason.length} reason${shortNoReason.length === 1 ? "" : "s"} to give above` : "Make final"}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {fullMissing && (
          <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-fg">
            A full count has every item — {uncounted.length} not counted yet. Enter 0 for what isn&apos;t there.
          </p>
        )}
        {partial.length > 0 && (
          <div className="space-y-2 rounded-xl bg-warning-soft px-3 py-2.5">
            <p className="text-sm text-warning-fg"><UiText>Some sizes of these products aren&apos;t counted — they keep their old figure unless you set them to 0.</UiText></p>
            <ul className="space-y-1.5">
              {partial.map((p) => (
                <li key={p.productId} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate text-fg">
                    {p.name} · {p.left} not counted
                  </span>
                  <button type="button" onClick={() => onRestToZero(p.productId)} className="h-8 shrink-0 rounded-full bg-surface px-3 text-xs font-medium text-fg ring-1 ring-line-subtle active:scale-95">
                    <UiText>Set to 0</UiText>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {confirming && (
          <p className="rounded-xl bg-accent/[0.04] px-3 py-2 text-sm text-fg">
            <UiText>Stock and the books change now, with today&apos;s date. Sales and parcels since each item was counted are carried over. A loss over the limit waits for the owner.</UiText>
          </p>
        )}
        {session.seesCost && differ.length > 0 && unpriced === differ.length && <p className="text-xs text-fg-muted"><UiText>These items have no cost yet, so the count isn&apos;t priced.</UiText></p>}
        {session.seesCost && differ.length > 0 && unpriced < differ.length && (
          <dl className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-danger-soft px-3 py-2.5">
              <dt className="text-xs text-danger-fg"><UiText>Short, at cost</UiText></dt>
              <dd className="text-lg font-semibold tabular-nums text-danger-fg">{formatPriceWhole(lossValue)}</dd>
            </div>
            <div className="rounded-xl bg-success-soft px-3 py-2.5">
              <dt className="text-xs text-success-fg"><UiText>Found, at cost</UiText></dt>
              <dd className="text-lg font-semibold tabular-nums text-success-fg">{formatPriceWhole(gainValue)}</dd>
            </div>
            {unpriced > 0 && <p className="col-span-2 text-xs text-fg-muted">{unpriced} item{unpriced === 1 ? " has" : "s have"} no cost yet — not in these totals.</p>}
          </dl>
        )}
        {shortNoReason.length > 0 && shortIds.length > 1 && (
          <div className="space-y-2 rounded-xl bg-warning-soft px-3 py-2.5" data-testid="count-review-same-reason">
            <p className="text-sm text-warning-fg">
              {shortNoReason.length} short {shortNoReason.length === 1 ? "item needs" : "items need"} a reason. The same for every short item:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SHORT_REASONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  disabled={saveReasons.isPending}
                  onClick={() => saveReasons.mutate({ variantIds: shortIds, reason: o.value })}
                  className="h-9 rounded-full bg-surface px-3.5 text-sm font-medium text-fg ring-1 ring-line-subtle transition-transform active:scale-95 disabled:opacity-60"
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {differ.length === 0 ? (
          <p className="text-sm text-fg-muted"><UiText>Everything counted matches the books.</UiText></p>
        ) : (
          <ul className="ui-inset divide-y divide-line-subtle overflow-hidden">
            {differ.map(({ l, f, diff }) => {
              const short = (diff ?? 0) < 0;
              const needs = needIds.has(l.variantId);
              // a short line picks from the loss reasons; a line over the books from found / miscounted
              const options = short ? SHORT_REASONS : OVER_REASONS;
              return (
                <li key={l.variantId} className={cn("px-3 py-2.5", needs && "bg-warning-soft/60")} data-testid={needs ? "count-review-needs-reason" : undefined}>
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-fg">{l.productName}</p>
                      <p className="truncate text-xs text-fg-muted">
                        {variantWords(l)} · counted {f.good}, books {l.expected}
                        {f.damaged > 0 && ` · ${f.damaged} damaged`}
                        {!needs && reasonWord(l.reason) && ` · ${reasonWord(l.reason)}`}
                      </p>
                    </div>
                    <span className={cn("shrink-0 text-base font-semibold tabular-nums", short ? "text-danger-fg" : "text-success-fg")}>{(diff ?? 0) > 0 ? `+${diff}` : diff}</span>
                  </div>
                  {(needs || short) && (
                    <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={`Reason for ${l.productName} ${variantWords(l)}`}>
                      {options.map((o) => {
                        const on = l.reason === o.value;
                        return (
                          <button
                            key={o.value}
                            type="button"
                            aria-pressed={on}
                            disabled={saveReasons.isPending}
                            onClick={() => saveReasons.mutate({ variantIds: [l.variantId], reason: o.value })}
                            className={cn(
                              "h-8 rounded-full px-3 text-xs font-medium transition-colors active:scale-95 disabled:opacity-60",
                              on ? "bg-fg text-surface" : needs ? "bg-surface text-fg ring-1 ring-warning-line" : "bg-accent/[0.05] text-fg-muted",
                            )}
                          >
                            {o.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
