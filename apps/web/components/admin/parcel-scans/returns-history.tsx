"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, Download, MessageCircle, PackageOpen, Phone, SearchX } from "lucide-react";
import {
  addDays,
  businessDate,
  DISPLAY_LOCALE,
  toBdInternationalDigits,
  type ReturnPieces,
  type ReturnsHistory as History,
  type ReturnsHistoryDay,
  type ReturnsHistoryOutcome,
  type ReturnsHistoryParcel,
  type ReturnsWaitingParcel,
} from "@clothing-brand/shared";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { CallLink } from "@/components/admin/softphone/call-link";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import * as parcelApi from "@/lib/api/parcel-scans";
import { downloadCsv, toCsv } from "@/lib/csv";
import { formatCount, formatPriceWhole, formatStoreTime } from "@/lib/format";
import { getStoreConfig } from "@/lib/store-config";
import { cn } from "@/lib/utils";

/**
 * Returns history — every parcel that came back, by store day (GET /api/parcel-scans/returns-history). Phone first: a
 * strip of days to tap, the day's figures, what comes back most and who keeps sending parcels back, then each parcel with
 * what was in it. A search (order, phone, name) looks through the last year.
 */

const PRESETS = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "month", label: "This month" },
] as const;
type Preset = (typeof PRESETS)[number]["id"];

const OUTCOME: Record<ReturnsHistoryOutcome, { label: string; variant: NonNullable<BadgeProps["variant"]> }> = {
  FULL_RETURN: { label: "Returned", variant: "neutral" },
  RETURN: { label: "Returned", variant: "neutral" },
  PARTIAL: { label: "Kept some", variant: "info" },
  NOT_DELIVERED: { label: "Not delivered", variant: "danger" },
  SCANNED: { label: "Not inspected yet", variant: "warning" },
};

const PIECE_LABELS: Array<{ key: keyof ReturnPieces; label: string; className: string }> = [
  { key: "good", label: "good", className: "bg-success-50 text-success-700" },
  { key: "damaged", label: "damaged", className: "bg-danger-50 text-danger-700" },
  { key: "missing", label: "missing", className: "bg-warning-50 text-warning-800" },
  { key: "wrong", label: "wrong item", className: "bg-warning-50 text-warning-800" },
];

function rangeOf(preset: Preset, today: string): { from: string; to: string } {
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: addDays(today, -6), to: today };
  if (preset === "30d") return { from: addDays(today, -29), to: today };
  return { from: `${today.slice(0, 8)}01`, to: today };
}

/** A store day ("2026-12-06") as words. The day string is already in the store's zone, so it is read as UTC. */
function dayLabel(day: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

const pieceTotal = (p: ReturnPieces) => p.good + p.damaged + p.missing + p.wrong;
const pcs = (n: number) => `${formatCount(n)} ${n === 1 ? "pc" : "pcs"}`;

export function ReturnsHistory() {
  const today = useMemo(() => businessDate(new Date(), getStoreConfig().timezone), []);
  const [preset, setPreset] = useState<Preset>("7d");
  const [day, setDay] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const range = rangeOf(preset, today);

  const history = useQuery({
    queryKey: ["parcel-scans", "returns-history", range.from, range.to, q],
    queryFn: () => parcelApi.returnsHistory({ ...range, ...(q ? { q } : {}) }),
    placeholderData: (prev) => prev,
  });
  const data = history.data;
  const searching = Boolean(q);

  // A day picked outside the range (after switching presets) stops filtering.
  useEffect(() => {
    if (day && (day < range.from || day > range.to)) setDay(null);
  }, [day, range.from, range.to]);

  const shown = useMemo(() => (data ? data.parcels.filter((p) => searching || !day || p.day === day) : []), [data, day, searching]);
  const selectedDay = day && data ? data.days.find((d) => d.day === day) ?? null : null;

  const exportCsv = () => {
    if (!data) return;
    const rows = shown.map((p) => ({
      day: p.day,
      time: formatStoreTime(p.at),
      order: p.orderNumber,
      customer: p.customerName,
      phone: p.customerPhone,
      area: p.area,
      outcome: OUTCOME[p.outcome].label,
      items: p.items.map((i) => `${i.name}${i.size ? ` ${i.size}` : ""}${i.color ? ` ${i.color}` : ""}`).join("; "),
      good: p.pieces.good,
      damaged: p.pieces.damaged,
      missing: p.pieces.missing,
      wrong: p.pieces.wrong,
      value: p.value ?? "",
      returnCharge: p.returnCharge ?? "",
      by: p.by ?? "",
      note: p.note ?? "",
    }));
    const columns = Object.keys(rows[0] ?? { day: "" }).map((key) => ({ key, label: key }));
    downloadCsv(`returns-${searching ? "search" : day ?? `${data.from}_${data.to}`}.csv`, toCsv(columns, rows));
  };

  return (
    <div className="max-w-6xl pb-24 lg:pb-8">
      {/* Sticky controls: search and range stay in reach while the list scrolls under them. */}
      <div className="sticky top-0 z-sticky -mx-4 bg-canvas/95 px-4 pb-3 pt-3 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:flex lg:items-center lg:gap-3">
        <div className="flex min-w-0 items-center gap-2 lg:flex-1">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Order, phone or name…"
            aria-label="Search returns"
            wrapperClassName="min-w-0 flex-1"
            data-testid="returns-history-search"
          />
          <Button variant="outline" size="icon-sm" onClick={exportCsv} disabled={!shown.length} aria-label="Download as CSV" title="Download as CSV">
            <Download size={17} aria-hidden="true" />
          </Button>
        </div>
        {!searching && (
          <div className="-mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:mt-0 lg:shrink-0" role="group" aria-label="Range">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={preset === p.id}
                onClick={() => {
                  setPreset(p.id);
                  setDay(null);
                }}
                className={cn(
                  "h-control shrink-0 rounded-full px-3.5 whitespace-nowrap max-sm:flex-auto max-sm:px-2 text-sm font-medium transition-colors",
                  preset === p.id ? "bg-fg text-surface" : "bg-ink-900/[0.05] text-fg-muted hover:text-fg",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {history.isError && !data ? (
        <ErrorState className="mt-6" description="Couldn't load the returns. Check your connection and try again." onRetry={() => void history.refetch()} />
      ) : !data ? (
        <HistorySkeleton />
      ) : (
        <div
          className={cn(
            "space-y-4 transition-opacity lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start lg:gap-x-6 lg:gap-y-4 lg:space-y-0",
            history.isFetching && "opacity-70",
          )}
          aria-busy={history.isFetching}
        >
          {searching ? (
            <p className="text-sm text-fg-muted lg:col-span-2" role="status">
              {data.parcels.length ? `${formatCount(data.parcels.length)} ${data.parcels.length === 1 ? "parcel" : "parcels"} back in the last year for “${q}”` : null}
            </p>
          ) : (
            <>
              {data.days.length > 1 && (
                <div className="lg:col-start-1 lg:row-start-1">
                  <DayStrip days={data.days} selected={day} onSelect={(d) => setDay((cur) => (cur === d ? null : d))} />
                </div>
              )}
              <aside aria-label="Summary" className="space-y-4 lg:col-start-2 lg:row-span-3 lg:row-start-1">
                <Figures history={data} day={selectedDay} />
                {!day && data.waiting.length > 0 && <WaitingOnCustomer waiting={data.waiting} />}
                {!day && <Insights history={data} />}
              </aside>
            </>
          )}

          {data.truncated && <p className="rounded-xl bg-info-50 px-3 py-2 text-sm text-info-800 lg:col-start-1">Showing the newest 500 parcels. Pick a shorter range to see the rest.</p>}

          <div className={searching ? "lg:col-span-2" : "lg:col-start-1"}>
          {shown.length === 0 ? (
            searching ? (
              <EmptyState icon={SearchX} variant="bordered" title="Nothing came back for that" description="Check the order number or phone — the search looks through the last year." />
            ) : (
              <EmptyState
                icon={PackageOpen}
                variant="bordered"
                title={day ? `Nothing came back on ${dayLabel(day, { weekday: "long", day: "numeric", month: "short" })}` : "No parcels came back"}
                description="Parcels show here once they are received on Returns in."
                action={
                  <Link href="/admin/orders/returns-in" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Open Returns in
                  </Link>
                }
              />
            )
          ) : (
            <ParcelList parcels={shown} />
          )}
          </div>
        </div>
      )}
    </div>
  );
}

/** One column per day, its bar as tall as that day's parcels — tap one to see only that day. Newest on the right. */
function DayStrip({ days, selected, onSelect }: { days: ReturnsHistoryDay[]; selected: string | null; onSelect: (day: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...days.map((d) => d.parcels));
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [days.length]);
  return (
    <div ref={ref} className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0" role="group" aria-label="Days" data-testid="returns-day-strip">
      {days.map((d) => {
        const on = selected === d.day;
        return (
          <button
            key={d.day}
            type="button"
            aria-pressed={on}
            aria-label={`${dayLabel(d.day, { weekday: "long", day: "numeric", month: "long" })}: ${d.parcels} ${d.parcels === 1 ? "parcel" : "parcels"}`}
            onClick={() => onSelect(d.day)}
            className={cn(
              "flex w-11 shrink-0 flex-col items-center gap-1 rounded-2xl px-1 pb-1.5 pt-2 transition-colors",
              on ? "bg-fg text-surface" : "text-fg-muted hover:bg-ink-900/[0.04]",
            )}
          >
            <span className={cn("text-xs font-semibold tabular-nums", on ? "text-surface" : d.parcels ? "text-fg" : "text-fg-subtle")}>{d.parcels}</span>
            <span className="flex h-12 w-2.5 items-end overflow-hidden rounded-full bg-ink-900/[0.06]" aria-hidden="true">
              <span className={cn("w-full rounded-full", on ? "bg-surface" : "bg-accent")} style={{ height: d.parcels ? `${Math.max(12, (d.parcels / max) * 100)}%` : 0 }} />
            </span>
            <span className="text-xs leading-none">{dayLabel(d.day, { weekday: "short" })}</span>
            <span className={cn("text-xs font-medium leading-none tabular-nums", on ? "text-surface" : "text-fg")}>{dayLabel(d.day, { day: "numeric" })}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The range's (or the picked day's) headline figures. */
function Figures({ history, day }: { history: History; day: ReturnsHistoryDay | null }) {
  const parcels = day ? day.parcels : history.totals.parcels;
  const pieces = day ? day.pieces : history.totals.pieces;
  const charge = day ? day.returnCharge : history.totals.returnCharge;
  const value = day ? day.value : history.totals.value;
  const rate = !day && history.totals.booked > 0 ? Math.round((history.totals.parcels / history.totals.booked) * 100) : null;
  const notDelivered = day ? null : history.totals.notDelivered;
  return (
    <section aria-label="Figures" className="rounded-2xl border border-line-subtle bg-surface p-4">
      <p className="text-xs font-medium text-fg-muted">
        {day ? dayLabel(day.day, { weekday: "long", day: "numeric", month: "long" }) : `${dayLabel(history.from, { day: "numeric", month: "short" })} – ${dayLabel(history.to, { day: "numeric", month: "short" })}`}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-2">
        <Figure label="Parcels back" value={formatCount(parcels)} sub={notDelivered ? `${notDelivered} not delivered` : undefined} />
        <Figure label="Pieces" value={formatCount(pieceTotal(pieces))} sub={pieces.damaged + pieces.missing + pieces.wrong ? `${pieces.good} good · ${pieces.damaged + pieces.missing + pieces.wrong} need a look` : pieces.good ? "all good" : undefined} />
        {rate !== null ? <Figure label="Return rate" value={`${rate}%`} sub={`vs ${formatCount(history.totals.booked)} booked`} /> : value !== null && <Figure label="Worth" value={formatPriceWhole(value)} sub="at order prices" />}
        {charge !== null && <Figure label="Return charge" value={formatPriceWhole(charge)} sub="collected on returns" />}
      </div>
    </section>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-fg-muted">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight text-fg">{value}</p>
      {sub && <p className="truncate text-xs text-fg-subtle">{sub}</p>}
    </div>
  );
}

const DAY_MS = 86_400_000;

/**
 * Parcels received with pieces still out: a different item came back, or something was missing. Our piece is with the
 * customer (or lost on the way) — call them, and receive it on Returns in when it comes back. Oldest first.
 */
function WaitingOnCustomer({ waiting }: { waiting: ReturnsWaitingParcel[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? waiting : waiting.slice(0, 3);
  const now = Date.now();
  return (
    <section className="rounded-2xl border border-warning-200 bg-surface p-4" aria-labelledby="returns-waiting" data-testid="returns-waiting">
      <h2 id="returns-waiting" className="flex items-center gap-1.5 text-sm font-semibold text-fg">
        <AlertTriangle size={15} className="text-warning-700" aria-hidden="true" />
        Our pieces still out · {waiting.length}
      </h2>
      <p className="mt-0.5 text-xs text-fg-muted">A different item came back, or something was missing. Call the customer; receive it on Returns in when it comes back.</p>
      <ul className="mt-2 divide-y divide-line-subtle">
        {shown.map((w) => {
          const days = Math.floor((now - new Date(w.since).getTime()) / DAY_MS);
          return (
            <li key={w.orderId} className="py-2.5">
              <div className="flex items-center gap-2">
                <Link href={`/admin/orders/${w.orderId}`} className="min-w-0 truncate font-mono text-sm font-medium text-fg underline-offset-2 hover:underline">
                  {w.orderNumber}
                </Link>
                <span className={cn("shrink-0 text-xs tabular-nums", days >= 3 ? "font-medium text-warning-800" : "text-fg-muted")}>{days === 0 ? "today" : days === 1 ? "1 day" : `${days} days`}</span>
                <span className="ml-auto flex shrink-0 items-center">
                  <ContactButtons phone={w.customerPhone} name={w.customerName} orderId={w.orderId} />
                </span>
              </div>
              <p className="truncate text-sm text-fg-muted">{w.customerName}</p>
              <ul className="mt-1.5 space-y-1.5">
                {w.items.map((i, n) => (
                  <li key={n} className="text-sm">
                    <p className="line-clamp-2 break-words text-fg">
                      {i.name}
                      {(i.size || i.color) && <span className="text-fg-muted"> · {[i.size, i.color].filter(Boolean).join(" · ")}</span>}
                    </p>
                    {i.wrong > 0 && (
                      <p className="text-xs text-warning-800">
                        {i.wrong} with the customer · {i.cameInstead.length ? `came instead: ${i.cameInstead.join(", ")}` : "something else came back"}
                      </p>
                    )}
                    {i.missing > 0 && <p className="text-xs text-warning-800">{i.missing} missing</p>}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      {waiting.length > 3 && (
        <button type="button" onClick={() => setAll((a) => !a)} className="mt-1 min-h-[40px] text-sm font-medium text-fg-muted hover:text-fg" aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${waiting.length}`}
        </button>
      )}
    </section>
  );
}

/** What comes back most, and the customers who keep sending parcels back — each with a call and a WhatsApp. */
function Insights({ history }: { history: History }) {
  const { items, customers } = history.insights;
  if (!items.length && !customers.length) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
      {items.length > 0 && (
        <section className="rounded-2xl border border-line-subtle bg-surface p-4" aria-labelledby="returns-top-items">
          <h2 id="returns-top-items" className="text-sm font-semibold text-fg">
            Comes back most
          </h2>
          <ol className="mt-2 space-y-1.5">
            {items.map((i) => (
              <li key={`${i.name}|${i.size}|${i.color}`} className="flex items-baseline justify-between gap-3 text-sm">
                <span className="line-clamp-2 min-w-0 break-words text-fg">
                  {i.name}
                  {(i.size || i.color) && <span className="text-fg-muted"> · {[i.size, i.color].filter(Boolean).join(" · ")}</span>}
                </span>
                <span className="shrink-0 tabular-nums text-fg-muted">{pcs(i.pieces)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {customers.length > 0 && (
        <section className="rounded-2xl border border-warning-200 bg-warning-50/50 p-4" aria-labelledby="returns-repeat-customers">
          <h2 id="returns-repeat-customers" className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            <AlertTriangle size={15} className="text-warning-700" aria-hidden="true" />
            Sent back more than once
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">In the last 180 days — call before sending them the next one.</p>
          <ul className="mt-2 divide-y divide-line-subtle">
            {customers.map((c) => (
              <li key={c.phone} className="flex items-center gap-2 py-1.5">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words text-sm text-fg">{c.name || c.phone}</p>
                  <p className="text-xs tabular-nums text-fg-muted">
                    {c.phone} · {c.parcels} parcels back
                  </p>
                </div>
                <ContactButtons phone={c.phone} name={c.name} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Call (through the softphone when it is on) and WhatsApp. */
function ContactButtons({ phone, name, orderId }: { phone: string; name?: string; orderId?: string }) {
  const icon = buttonVariants({ variant: "ghost", size: "icon" });
  return (
    <>
      <CallLink phone={phone} name={name} orderId={orderId} className={icon} aria-label={`Call ${phone}`} title="Call">
        <Phone size={16} aria-hidden="true" />
      </CallLink>
      <a href={`https://wa.me/${toBdInternationalDigits(phone)}`} target="_blank" rel="noreferrer" className={icon} aria-label={`WhatsApp ${phone}`} title="WhatsApp">
        <MessageCircle size={16} aria-hidden="true" />
      </a>
    </>
  );
}

/** Parcels grouped under their day, newest first. */
function ParcelList({ parcels }: { parcels: ReturnsHistoryParcel[] }) {
  const groups = useMemo(() => {
    const byDay = new Map<string, ReturnsHistoryParcel[]>();
    for (const p of parcels) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p]);
    return [...byDay.entries()];
  }, [parcels]);
  return (
    <div className="space-y-5" data-testid="returns-history-list">
      {groups.map(([day, list]) => (
        <section key={day} aria-label={dayLabel(day, { weekday: "long", day: "numeric", month: "long" })}>
          <h2 className="mb-2 flex items-baseline justify-between px-1 text-sm font-semibold text-fg">
            {dayLabel(day, { weekday: "short", day: "numeric", month: "short" })}
            <span className="text-xs font-normal tabular-nums text-fg-muted">
              {list.length} {list.length === 1 ? "parcel" : "parcels"} · {pcs(list.reduce((s, p) => s + pieceTotal(p.pieces), 0))}
            </span>
          </h2>
          <ul className="space-y-2">
            {list.map((p) => (
              <ParcelRow key={p.key} parcel={p} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ParcelRow({ parcel: p }: { parcel: ReturnsHistoryParcel }) {
  const [open, setOpen] = useState(false);
  const outcome = OUTCOME[p.outcome];
  return (
    <li className="overflow-hidden rounded-2xl border border-line-subtle bg-surface" data-testid="returns-history-parcel">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="block w-full px-3.5 py-3 text-left transition-colors hover:bg-ink-900/[0.02]">
        <div className="flex items-center gap-2">
          <span className="min-w-0 truncate font-mono text-sm font-medium text-fg">{p.orderNumber}</span>
          <span className="ml-auto shrink-0 text-xs tabular-nums text-fg-muted">{formatStoreTime(p.at)}</span>
          <ChevronDown size={16} className={cn("shrink-0 text-fg-subtle transition-transform", open && "rotate-180")} aria-hidden="true" />
        </div>
        <p className="mt-1 truncate text-sm text-fg-muted">
          {p.customerName}
          {p.area && ` · ${p.area}`}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Badge variant={outcome.variant}>{outcome.label}</Badge>
          <PieceChips pieces={p.pieces} />
          {p.earlierReturns > 0 && <Badge variant="warning">Sent back {p.earlierReturns === 1 ? "once" : `${p.earlierReturns}×`} before</Badge>}
          {p.corrected && <Badge variant="outline">Corrected</Badge>}
        </div>
      </button>
      {open && (
        <div className="space-y-3 border-t border-line-subtle px-3.5 pb-3.5 pt-3">
          {p.items.length > 0 ? (
            <ul className="space-y-2">
              {p.items.map((i, n) => (
                <li key={n} className="text-sm">
                  <p className="text-fg">
                    {i.name}
                    {(i.size || i.color) && <span className="text-fg-muted"> · {[i.size, i.color].filter(Boolean).join(" · ")}</span>}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <PieceChips pieces={i} />
                  </div>
                  {i.cameInstead.length > 0 && <p className="mt-1 text-xs text-fg-muted">Came back instead: {i.cameInstead.join(", ")}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-fg-muted">Scanned back on a quick receipt — open Returns in to say what was in it.</p>
          )}
          {p.note && <p className="rounded-xl bg-surface-muted px-3 py-2 text-sm text-fg-muted">{p.note}</p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-fg-muted">
            {p.by && (
              <>
                <dt>Received by</dt>
                <dd className="text-right text-fg">{p.by}</dd>
              </>
            )}
            {p.value !== null && p.value > 0 && (
              <>
                <dt>Worth</dt>
                <dd className="text-right tabular-nums text-fg">{formatPriceWhole(p.value)}</dd>
              </>
            )}
            {p.returnCharge !== null && p.returnCharge > 0 && (
              <>
                <dt>Return charge</dt>
                <dd className="text-right tabular-nums text-fg">{formatPriceWhole(p.returnCharge)}</dd>
              </>
            )}
          </dl>
          <div className="flex items-center gap-1">
            <Link href={`/admin/orders/${p.orderId}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "flex-1 sm:flex-none")}>
              Open order
            </Link>
            <ContactButtons phone={p.customerPhone} name={p.customerName} orderId={p.orderId} />
          </div>
        </div>
      )}
    </li>
  );
}

function PieceChips({ pieces }: { pieces: ReturnPieces }) {
  return (
    <>
      {PIECE_LABELS.filter((l) => pieces[l.key] > 0).map((l) => (
        <span key={l.key} className={cn("rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", l.className)}>
          {pieces[l.key]} {l.label}
        </span>
      ))}
    </>
  );
}

function HistorySkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="flex gap-1">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-24 w-11 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-20 w-full rounded-2xl" />
      <Skeleton className="h-20 w-full rounded-2xl" />
    </div>
  );
}
