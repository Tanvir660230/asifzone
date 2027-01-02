"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { COURIER_TRUST_LEVEL_LABEL, type CourierTrustLevel } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/empty-state";
import { TRUST_VARIANT } from "@/components/admin/orders/courier-record";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { formatCount, formatPriceWhole, formatStoreDate, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { courierReason } from "@/lib/admin/sentence-words";

/**
 * Courier check (2026-12-08): the orders waiting to be sent whose courier record says Risky or Watch, and whether the
 * verdicts were right — for booked parcels that finished, the level from the phone's last check before booking against
 * what happened. Everything from stored checks; nothing here asks Steadfast.
 */

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "danger" | "warning" }) {
  return (
    <Card className="p-3.5 sm:p-4">
      <p className="flex items-center gap-2 text-sm font-medium text-fg-muted">
        {tone && <span className={cn("h-2 w-2 rounded-full", tone === "danger" ? "bg-danger-solid" : "bg-warning-solid")} aria-hidden />}
        <UiText>{label}</UiText>
      </p>
      <p className="pt-1 text-xl font-semibold leading-tight tracking-tight tabular-nums text-fg sm:text-2xl">{value}</p>
      {note && <p className="mt-1 text-xs text-fg-muted"><UiText>{note}</UiText></p>}
    </Card>
  );
}

/** Delivered vs refused for one level, as a bar with the refusal rate. */
function AccuracyBar({ level, parcels, delivered, refused }: { level: CourierTrustLevel; parcels: number; delivered: number; refused: number }) {
  const t = useUiWords();
  const refusedPct = parcels ? Math.round((refused / parcels) * 100) : 0;
  return (
    <li className="grid grid-cols-[88px_minmax(0,1fr)_auto] items-center gap-3 py-2.5 sm:grid-cols-[110px_minmax(0,1fr)_auto]">
      <Badge variant={TRUST_VARIANT[level]} dot className="justify-self-start">
        <UiText>{COURIER_TRUST_LEVEL_LABEL[level]}</UiText>
      </Badge>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-hover" role="img" aria-label={t(`${delivered} delivered, ${refused} refused`)}>
        <div className="h-full bg-success-solid" style={{ width: `${(delivered / Math.max(1, parcels)) * 100}%` }} />
        <div className="h-full bg-danger-solid" style={{ width: `${(refused / Math.max(1, parcels)) * 100}%` }} />
      </div>
      <p className="text-right text-xs tabular-nums text-fg-muted">
        <span className={cn("font-semibold", refusedPct >= 20 ? "text-danger-fg" : "text-fg")}><UiText>{refusedPct}% refused</UiText></span>
        <span className="block">
          <UiText>{formatCount(refused)} of {formatCount(parcels)}</UiText>
        </span>
      </p>
    </li>
  );
}

export default function CourierTrustView() {
  const t = useUiWords();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["courier-trust-report"], queryFn: analyticsApi.getCourierTrustReport, staleTime: 60_000 });

  if (isError) return <ErrorState description="The courier check report didn't load." onRetry={() => void refetch()} />;
  if (isLoading || !data) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-accent/[0.04]" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl bg-accent/[0.04]" />
      </div>
    );
  }

  const { waiting, accuracy } = data;
  const finished = accuracy.rows.reduce((s, r) => s + r.parcels, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <Tile label="Risky, not sent yet" value={formatCount(waiting.risky)} tone={waiting.risky ? "danger" : undefined} note="Ask the delivery charge in advance" />
        <Tile label="Watch, not sent yet" value={formatCount(waiting.watch)} tone={waiting.watch ? "warning" : undefined} note="Call before sending" />
        <Tile label="Not checked" value={formatCount(waiting.unchecked)} note={`Of ${formatCount(waiting.scanned)} orders not booked yet`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert size={16} className="text-danger-fg" aria-hidden="true" /> <UiText>Waiting with a weak courier record</UiText>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {waiting.orders.length === 0 ? (
            <p className="flex items-center gap-2 py-4 text-sm text-fg-muted">
              <ShieldCheck size={16} className="text-success-fg" aria-hidden="true" />
              <UiText>No order waiting to be sent has a Risky or Watch record.</UiText>
            </p>
          ) : (
            <ul className="divide-y divide-line-subtle" data-testid="courier-trust-waiting">
              {waiting.orders.map((o) => (
                <li key={o.id}>
                  <Link
                    href={`/admin/orders/${o.id}`}
                    className="-mx-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2.5 transition-colors duration-fast ease-smooth hover:bg-accent/[0.03] sm:grid-cols-[6.5rem_minmax(0,1fr)_auto]"
                  >
                    {/* Phone: badge and amount on top, the order and its reasons in full below. */}
                    <span className="justify-self-start">
                      <Badge variant={TRUST_VARIANT[o.level]} dot>
                        <UiText>{COURIER_TRUST_LEVEL_LABEL[o.level]}</UiText>
                        {o.pct !== null && <span className="tabular-nums"> · {o.pct}%</span>}
                      </Badge>
                    </span>
                    <span className="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                      <span className="block truncate text-sm font-medium text-fg">
                        {o.orderNumber} · {o.customerName}
                      </span>
                      <span className="block text-xs text-fg-muted sm:truncate">{o.reasons.map((r) => courierReason(t, r)).join(" · ")}</span>
                    </span>
                    <span className="col-start-2 row-start-1 text-right text-xs tabular-nums text-fg-muted sm:col-start-3">
                      <span className="block font-medium text-fg">{formatPriceWhole(o.total)}</span>
                      <UiText>{timeAgo(o.createdAt)}</UiText>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle><UiText>Was the check right?</UiText></CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-fg-muted">
            <UiText>Booked parcels that finished since {formatStoreDate(accuracy.since, { day: "numeric", month: "short", year: "numeric" })}, by the courier record of the phone&apos;s last check before booking.
            Risky should be refused far more often than Safe.</UiText>
          </p>
          {finished === 0 ? (
            <p className="mt-4 rounded-lg bg-accent/[0.03] px-3 py-3 text-sm text-fg-muted" data-testid="courier-trust-accuracy-empty">
              <UiText>Nothing to compare yet. Every check is kept from 8 Dec 2026, so this fills in as checked orders are delivered or refused.</UiText>
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-line-subtle" data-testid="courier-trust-accuracy">
              {accuracy.rows.map((r) => (
                <AccuracyBar key={r.level} {...r} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
