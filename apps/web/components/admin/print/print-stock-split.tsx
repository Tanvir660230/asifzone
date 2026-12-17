"use client";

import { AlertCircle, ChevronDown, Clock, Loader2, PackageCheck, RotateCw } from "lucide-react";
import type { Order, PrintReadinessResponse } from "@clothing-brand/shared";
import { READINESS_WORD, groupByReadiness, notReadyIn, pieceName } from "@/lib/print-readiness";
import { Button } from "@/components/ui/button";

/**
 * Print in-stock orders first (docs/WAREHOUSE_OPERATIONS.md §3.5). Three groups the print page can pick with one tap —
 * ready (every piece on the shelf), waiting for stock, check first (not confirmed or on hold) — and what is missing. The
 * page opens on the ready group; a label for an order whose piece is not here is what goes wrong after printing.
 */
export function PrintStockSplit({
  orders,
  check,
  selected,
  onSelectOnly,
  onLeaveOut,
}: {
  orders: Order[];
  check: { status: "pending" | "error" | "success"; data?: PrintReadinessResponse; retry: () => void };
  selected: Set<string>;
  onSelectOnly: (ids: string[]) => void;
  onLeaveOut: (ids: string[]) => void;
}) {
  if (check.status === "pending") {
    return (
      <section className="flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-sm text-fg-muted" aria-live="polite" data-testid="print-stock-split">
        <Loader2 size={15} className="animate-spin" /> Checking the shelf for these orders…
      </section>
    );
  }
  if (check.status === "error" || !check.data) {
    return (
      <section className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-warning-line bg-warning-soft px-4 py-3 text-sm text-warning-fg" data-testid="print-stock-split">
        <AlertCircle size={15} className="shrink-0" />
        <span className="min-w-0 flex-1">Couldn&apos;t check the shelf — every order is selected, as before.</span>
        <Button variant="outline" size="sm" onClick={check.retry}>
          <RotateCw size={14} /> Try again
        </Button>
      </section>
    );
  }

  const map = check.data.orders;
  const ids = orders.map((o) => o.id);
  const groups = groupByReadiness(ids, map);
  const isOnly = (g: string[]) => g.length > 0 && g.length === selected.size && g.every((id) => selected.has(id));
  const notReady = notReadyIn(ids, selected, map);
  const byId = new Map(orders.map((o) => [o.id, o]));
  const shortPieces = check.data.shortages.reduce((s, x) => s + x.short, 0);

  const tiles = [
    { key: "ready", ids: groups.ready, icon: PackageCheck, title: "Ready to print", hint: "Every piece is on the shelf", tone: "text-success-fg" },
    { key: "waiting", ids: groups.waiting, icon: Clock, title: "Waiting for stock", hint: "A piece isn't on the shelf yet", tone: "text-warning-fg" },
    { key: "check", ids: groups.check, icon: AlertCircle, title: "Check first", hint: "Not confirmed or on hold", tone: "text-fg-muted" },
  ].filter((t) => t.key !== "check" || t.ids.length > 0);

  return (
    <section className="space-y-3 rounded-xl border border-line bg-white p-3 sm:p-4" data-testid="print-stock-split" aria-label="Stock check">
      <div className={`grid gap-2 ${tiles.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`} role="group" aria-label="Pick a group to print">
        {tiles.map((t) => {
          const active = isOnly(t.ids);
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              disabled={t.ids.length === 0}
              aria-pressed={active}
              data-testid={`print-group-${t.key}`}
              onClick={() => onSelectOnly(t.ids)}
              className={`flex min-h-14 items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-default disabled:opacity-50 ${
                active ? "border-brass-400 bg-brass-50" : "border-line hover:bg-surface-muted"
              }`}
            >
              <Icon size={18} className={`shrink-0 ${t.tone}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-fg">{t.title}</span>
                <span className="block truncate text-xs text-fg-muted">{t.hint}</span>
              </span>
              <span className="text-xl font-semibold tabular-nums text-fg">{t.ids.length}</span>
            </button>
          );
        })}
      </div>

      {notReady.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-fg" role="status" data-testid="print-not-ready-warning">
          <AlertCircle size={15} className="shrink-0" />
          <span className="min-w-0 flex-1 basis-56">
            {notReady.length} selected order{notReady.length === 1 ? " isn't" : "s aren't"} ready — the label can go out before the piece is here.
          </span>
          <Button variant="outline" size="sm" onClick={() => onLeaveOut(notReady)}>
            Leave {notReady.length === 1 ? "it" : "them"} out
          </Button>
        </div>
      )}

      {groups.ready.length === 0 && (
        <p className="text-sm text-fg-muted">No order has every piece on the shelf yet — nothing is selected. Pick a group above to print anyway.</p>
      )}

      {(groups.waiting.length > 0 || groups.check.length > 0) && (
        <details className="group rounded-lg border border-line" data-testid="print-missing">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium text-ink-700 [&::-webkit-details-marker]:hidden">
            <ChevronDown size={15} className="shrink-0 text-fg-subtle transition-transform group-open:rotate-180" />
            <span className="flex-1">
              {shortPieces > 0 ? `What's missing — ${shortPieces} piece${shortPieces === 1 ? "" : "s"}` : "Orders not in this print"}
            </span>
          </summary>
          <div className="space-y-4 border-t border-line-subtle px-3 py-3">
            {check.data.shortages.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-fg-muted">Pieces to bring</p>
                <ul className="divide-y divide-line-subtle">
                  {check.data.shortages.map((s) => (
                    <li key={s.variantId} className="flex flex-wrap items-baseline gap-x-3 py-1.5 text-sm">
                      <span className="min-w-0 flex-1 basis-40">
                        <span className="text-fg">{s.product}</span>
                        {pieceName(s) && <span className="text-fg-muted"> — {pieceName(s)}</span>}
                      </span>
                      <span className="shrink-0 tabular-nums text-ink-700">{s.short} short</span>
                      <span className="w-16 shrink-0 text-right text-xs tabular-nums text-fg-subtle">
                        {s.orders} order{s.orders === 1 ? "" : "s"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <p className="mb-1.5 text-xs font-medium text-fg-muted">Orders left out</p>
              <ul className="divide-y divide-line-subtle">
                {[...groups.waiting, ...groups.check].map((id) => {
                  const o = byId.get(id);
                  const r = map[id];
                  return (
                    <li key={id} className="py-1.5 text-sm">
                      <div className="flex items-baseline gap-2">
                        <span className="font-medium tabular-nums text-fg">{o?.orderNumber}</span>
                        <span className="min-w-0 flex-1 truncate text-fg-muted">{o?.customerName}</span>
                        <span className="shrink-0 text-xs text-fg-muted">{r ? READINESS_WORD[r.state] : "Not checked"}</span>
                      </div>
                      {r && r.missing.length > 0 && (
                        <p className="text-xs text-fg-muted">
                          Needs{" "}
                          {r.missing
                            .map((m) => `${pieceName(m) || m.product} ×${m.want - m.have}`)
                            .join(", ")}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </details>
      )}
    </section>
  );
}
