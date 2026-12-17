"use client";

import { useState } from "react";
import Link from "next/link";
import { type ParcelView, type ScanManifestParcel } from "@clothing-brand/shared";
import { ChevronDown, ChevronUp, PackageCheck, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as scansApi from "@/lib/api/parcel-scans";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ParcelHeader, ParcelLinesList } from "./parcel-card";

/** The parcel just scanned for dispatch: who it is for, what should be in it, where it stands — and, when switched on, a
 * content check (scan each item's SKU; the counts must reach what was ordered). The check writes nothing. */
export function DispatchParcel({
  parcel,
  checking,
  checked,
  onCheck,
  onClose,
}: {
  parcel: ParcelView;
  checking: boolean;
  checked: Map<string, number>;
  onCheck: (on: boolean) => void;
  onClose: () => void;
}) {
  const total = parcel.lines.reduce((s, l) => s + l.ordered, 0);
  const done = parcel.lines.reduce((s, l) => s + Math.min(l.ordered, checked.get(l.orderItemId) ?? 0), 0);
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5" aria-label={`Parcel ${parcel.orderNumber}`} data-testid="dispatch-parcel">
      <ParcelHeader parcel={parcel} compact />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-fg">
          {total} item{total === 1 ? "" : "s"}
          {checking && <span className="font-normal text-fg-muted"> · {done} of {total} checked</span>}
        </h3>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant={checking ? "secondary" : "outline"} onClick={() => onCheck(!checking)} aria-pressed={checking} data-testid="content-check">
            {checking ? "Stop checking" : "Check contents"}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose} aria-label="Hide the parcel's items">
            <ChevronUp size={15} aria-hidden="true" />
          </Button>
        </div>
      </div>
      {checking && <p className="mt-1 text-xs text-fg-muted">Scan each item&apos;s SKU barcode. A code that isn&apos;t one of these items is taken as the next parcel.</p>}
      <ParcelLinesList parcel={parcel} checked={checking ? checked : undefined} />
    </section>
  );
}

/** The parcel just added, from the manifest — no request. Its items load only when the operator opens them. */
export function LastParcel({ parcel, loading, onOpen }: { parcel: ScanManifestParcel; loading: boolean; onOpen: () => void }) {
  return (
    <section className="flex items-center gap-3 rounded-2xl border border-line-subtle bg-surface px-4 py-3" aria-label="Last parcel added" data-testid="last-parcel">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-fg">
        <PackageCheck size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-fg">
          {parcel.orderNumber}
          <span className="font-normal text-fg-muted"> · {parcel.customerName}</span>
        </p>
        <p className="truncate text-xs text-fg-subtle">
          {parcel.itemCount} item{parcel.itemCount === 1 ? "" : "s"}
          {parcel.area ? ` · ${parcel.area}` : ""}
        </p>
      </div>
      <Button size="sm" variant="outline" className="shrink-0 gap-1" onClick={onOpen} loading={loading} data-testid="open-parcel">
        Items
        <ChevronDown size={15} aria-hidden="true" />
      </Button>
    </section>
  );
}

/** Live dispatch progress against today's booked parcels, with an expandable list of the exact parcels still unscanned. */
export function DispatchProgress({
  summary,
  acceptedOrderIds,
  onAdd,
}: {
  summary: scansApi.DispatchSummary;
  acceptedOrderIds: Set<string>;
  onAdd: (orderNumber: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const remaining = summary.remaining ?? [];
  const inBatchToday = remaining.filter((r) => acceptedOrderIds.has(r.orderId)).length;
  const unscanned = remaining.filter((r) => !acceptedOrderIds.has(r.orderId));
  const query = search.trim().toLowerCase();
  const filtered = query
    ? unscanned.filter(
        (r) =>
          r.orderNumber.toLowerCase().includes(query) ||
          r.customerName.toLowerCase().includes(query) ||
          r.area.toLowerCase().includes(query) ||
          (r.consignmentId ?? "").toLowerCase().includes(query),
      )
    : unscanned;
  const remainingCount = Math.max(0, (summary.remainingTotal ?? remaining.length) - inBatchToday);
  const accounted = Math.min(summary.bookedToday, summary.handedOverToday + inBatchToday);
  const pct = summary.bookedToday > 0 ? Math.min(100, Math.round((accounted / summary.bookedToday) * 100)) : 0;
  const allDone = remainingCount === 0;

  return (
    <section className="rounded-2xl border border-line-subtle bg-surface p-3.5 sm:p-4" aria-label="Today's dispatch progress" data-testid="dispatch-progress">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            {allDone && <PackageCheck size={16} className="shrink-0 text-success-fg" aria-hidden="true" />}
            <span>
              {allDone ? "All booked parcels for today accounted for" : `${formatCount(accounted)} of ${formatCount(summary.bookedToday)} parcels accounted for`}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-fg-muted tabular-nums">
            {formatCount(summary.handedOverToday)} handed over
            {inBatchToday > 0 ? ` · ${formatCount(inBatchToday)} in this batch` : ""}
            {remainingCount > 0 ? ` · ${formatCount(remainingCount)} remaining` : ""}
          </p>
        </div>
        {remainingCount > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            data-testid="toggle-remaining-parcels"
          >
            <span>{open ? "Hide remaining" : `Show ${formatCount(remainingCount)} remaining`}</span>
            {open ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
          </Button>
        )}
      </div>

      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Today's dispatch completion">
        <div className={cn("h-full rounded-full transition-all duration-300", allDone ? "bg-success-solid" : "bg-accent")} style={{ width: `${pct}%` }} />
      </div>

      {open && unscanned.length > 0 && (
        <div className="mt-3 space-y-2">
          <label className="relative block">
            <span className="sr-only">Filter remaining parcels</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, name, area or consignment…"
              className="h-10 pl-9 pr-9 text-sm"
              data-testid="remaining-search"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-fg-muted hover:bg-accent/[0.05]"
              >
                <X size={14} />
              </button>
            )}
          </label>
          <ul className="max-h-64 divide-y divide-line-subtle overflow-y-auto rounded-xl border border-line-subtle" data-testid="remaining-parcels-list">
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-fg-muted">No remaining parcel matches &ldquo;{search.trim()}&rdquo;.</li>
            ) : (
              filtered.map((r) => (
                <li key={r.orderId} className="flex items-center gap-2.5 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-fg">
                      <Link href={`/admin/orders?open=${r.orderId}`} className="font-medium hover:underline">
                        {r.orderNumber}
                      </Link>
                      <span className="text-fg-muted"> · {r.customerName}</span>
                    </p>
                    <p className="truncate text-xs text-fg-subtle">
                      {r.itemCount} item{r.itemCount === 1 ? "" : "s"}
                      {r.area ? ` · ${r.area}` : ""}
                      {r.consignmentId ? ` · #${r.consignmentId}` : ""}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="ghost" className="shrink-0 gap-1" onClick={() => onAdd(r.orderNumber)} data-testid={`add-remaining-${r.orderNumber}`}>
                    <Plus size={14} aria-hidden="true" />
                    Add
                  </Button>
                </li>
              ))
            )}
            {!query && remainingCount > unscanned.length && (
              <li className="px-3 py-2 text-center text-xs text-fg-muted">
                Showing first {unscanned.length} of {formatCount(remainingCount)} remaining parcels.
              </li>
            )}
          </ul>
        </div>
      )}
    </section>
  );
}
