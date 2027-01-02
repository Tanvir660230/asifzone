"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import { fixStockHistory, getStockHealth, stockKeys, type StockDataHealth } from "@/lib/api/stock";
import { formatBookDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { num } from "./stock-shared";
import { UiText } from "@/components/ui/ui-text";

/**
 * Stock data health (owner 2026-12-02, stock page phase 2): a small badge by the page title — green when every size's
 * stock matches its history (and its costing position), amber with the count when not. It opens the list: what is off,
 * by how much, and — for the owner — "Fix history", which writes the missing opening lines (stock and the books unchanged).
 */
export function DataHealthBadge({ canFix }: { canFix: boolean }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: stockKeys.health(), queryFn: getStockHealth, staleTime: 60_000 });
  if (!q.data) return null;
  const problems = q.data.historyGaps.length + q.data.costGaps.length;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="stock-health"
        className={cn(
          "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold transition-colors",
          problems ? "bg-warning-100 text-warning-fg hover:bg-warning-200" : "bg-success-100 text-success-fg hover:bg-success-200",
        )}
      >
        {problems ? <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
        <UiText>{problems ? `Data health · ${num(problems)} to look at` : "Data health ✓"}</UiText>
      </button>
      {open && <HealthSheet data={q.data} canFix={canFix} onClose={() => setOpen(false)} />}
    </>
  );
}

function HealthSheet({ data, canFix, onClose }: { data: StockDataHealth; canFix: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const fixable = data.historyGaps.filter((g) => g.fixable);
  const [confirming, setConfirming] = useState(false);
  const fix = useMutation({
    mutationFn: () => fixStockHistory(fixable.map((g) => g.variantId)),
    onSuccess: (r) => {
      toast.success(`History fixed on ${num(r.fixed)} size${r.fixed === 1 ? "" : "s"} — stock unchanged`);
      void qc.invalidateQueries({ queryKey: stockKeys.all });
      setConfirming(false);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't fix the history")),
  });
  const ok = data.historyGaps.length === 0 && data.costGaps.length === 0;
  return (
    <Modal
      open
      onClose={onClose}
      title="Stock data health"
      description={`Checked ${formatBookDate(data.checkedAt.slice(0, 10))} · every size's stock against its history${data.costGaps.length || data.unvalued.pieces ? " and its costs" : ""}`}
      widthClassName="max-w-lg"
      footer={
        canFix && fixable.length > 0 ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Close</Button>
            {confirming ? (
              <Button loading={fix.isPending} onClick={() => fix.mutate()} data-testid="stock-health-fix-confirm">Yes, write {num(fixable.length)} opening lines</Button>
            ) : (
              <Button onClick={() => setConfirming(true)} data-testid="stock-health-fix">Fix history on {num(fixable.length)} size{fixable.length === 1 ? "" : "s"}</Button>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {ok ? (
          <p className="flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2.5 text-sm text-success-fg"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> <UiText>Every size&apos;s stock matches its history.</UiText></p>
        ) : (
          <p className="text-sm text-fg-muted">
            <UiText>A size&apos;s stock should equal the sum of everything that came in and went out. Where it doesn&apos;t, its sales speed and history are off.</UiText>
          </p>
        )}
        {confirming && (
          <p className="rounded-xl bg-accent/[0.04] px-3 py-2 text-sm text-fg">
            <UiText>Each fixed size gets one “opening stock” line on the day it was made, for the units missing from its history. Stock, costs and the books don&apos;t change.</UiText>
          </p>
        )}
        {data.historyGaps.length > 0 && (
          <section>
            <h3 className="ui-subheading mb-1.5">Stock ≠ history · {num(data.historyGaps.length)}</h3>
            <ul className="ui-inset divide-y divide-line-subtle overflow-hidden">
              {data.historyGaps.slice(0, 60).map((g) => (
                <li key={g.variantId} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-fg">{g.name}</p>
                    <p className="truncate text-xs text-fg-muted">
                      stock {num(g.stock)} · history {num(g.history)} · made {formatBookDate(g.madeOn)}
                      {g.why ? ` · ${g.why}` : ""}
                    </p>
                  </div>
                  <span className={cn("shrink-0 text-sm font-semibold tabular-nums", g.missing > 0 ? "text-warning-fg" : "text-danger-fg")}>
                    {g.missing > 0 ? `${num(g.missing)} missing` : `${num(-g.missing)} extra`}
                  </span>
                </li>
              ))}
            </ul>
            {data.historyGaps.length > 60 && <p className="mt-1 text-xs text-fg-muted">and {num(data.historyGaps.length - 60)} more</p>}
            {!canFix && fixable.length > 0 && <p className="mt-2 text-xs text-fg-muted"><UiText>The owner can fix the history from here.</UiText></p>}
          </section>
        )}
        {data.costGaps.length > 0 && (
          <section>
            <h3 className="ui-subheading mb-1.5">Stock ≠ costing · {num(data.costGaps.length)}</h3>
            <ul className="space-y-1 text-sm">
              {data.costGaps.slice(0, 20).map((g) => (
                <li key={g.variantId} className="flex justify-between gap-3"><span className="truncate">{g.name}</span><span className="shrink-0 tabular-nums text-fg-muted">stock {num(g.stock)} · costed {num(g.position)}</span></li>
              ))}
            </ul>
          </section>
        )}
        {data.unvalued.pieces > 0 && (
          <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-fg">
            {num(data.unvalued.pieces)} pieces on {num(data.unvalued.items)} size{data.unvalued.items === 1 ? "" : "s"} have no cost yet, so the stock value leaves them out.
          </p>
        )}
      </div>
    </Modal>
  );
}
