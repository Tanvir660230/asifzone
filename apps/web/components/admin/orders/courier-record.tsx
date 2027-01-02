"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck, ShieldQuestion, TrendingDown, TrendingUp } from "lucide-react";
import {
  COURIER_TRUST_ADVICE_TEXT,
  COURIER_TRUST_LEVEL_LABEL,
  courierTrust,
  type CourierCheckPoint,
  type CourierTrust,
  type CourierTrustLevel,
  type DeliveryScore,
  type Order,
} from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Popover } from "@/components/ui/popover";
import { getOrderRisk } from "@/lib/api/admin-analytics";
import { formatCount, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DetailSection } from "./detail/detail-section";
import { AdvanceAsk } from "./detail/store-history";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { courierReason } from "@/lib/admin/sentence-words";

/**
 * The courier record of a phone (2026-12-08): Steadfast's cross-shop parcels, this store's own history with the number,
 * other merchants' reports and the trend of past checks, as one level and one piece of advice (courierTrust in
 * @clothing-brand/shared — the same arithmetic the Tahafi chat app uses). A signal for a person, never a block.
 */

export const TRUST_VARIANT: Record<CourierTrustLevel, "success" | "warning" | "danger" | "info" | "neutral"> = {
  SAFE: "success",
  WATCH: "warning",
  RISKY: "danger",
  NEW: "info",
  UNCHECKED: "neutral",
};

export const TRUST_ICON = { SAFE: ShieldCheck, WATCH: AlertTriangle, RISKY: ShieldAlert, NEW: ShieldQuestion, UNCHECKED: ShieldQuestion } as const;

/** Tone of the big figure and the icon tile per level (token colours only). */
export const TRUST_TONE: Record<CourierTrustLevel, { tile: string; text: string }> = {
  SAFE: { tile: "bg-success-100 text-success-fg", text: "text-success-fg" },
  WATCH: { tile: "bg-warning-100 text-warning-fg", text: "text-warning-fg" },
  RISKY: { tile: "bg-danger-100 text-danger-fg", text: "text-danger-fg" },
  NEW: { tile: "bg-info-100 text-info-fg", text: "text-fg" },
  UNCHECKED: { tile: "bg-surface-hover text-fg-muted", text: "text-fg" },
};

/** The one-line tooltip text of a verdict. */
export function trustSummary(t: CourierTrust, checkedAt?: string | null, say: (phrase: string) => string = (phrase) => phrase): string {
  return [`${say(COURIER_TRUST_LEVEL_LABEL[t.level])}: ${say(COURIER_TRUST_ADVICE_TEXT[t.advice])}`, ...t.reasons.map((r) => courierReason(say, r)), checkedAt ? say("Checked {when}").replace("{when}", say(timeAgo(checkedAt))) : ""].filter(Boolean).join("\n");
}

/** Compact badge for lists and the phone line: "86% · 13/15" ("2/3 delivered" while the record is thin; counts are every courier together), coloured by level, a red dot when other merchants reported
 * the number. `history`: this store's record with the phone, when the caller has it (the list's risk query). Tapping it
 * opens the why: the advice, the reasons and the couriers one by one — a phone has no hover for the tooltip. */
export function CourierTrustBadge({
  score,
  history,
  onCheck,
  checking = false,
}: {
  score: DeliveryScore | null | undefined;
  history?: { delivered: number; partial?: number; refused: number } | null;
  onCheck?: () => void;
  checking?: boolean;
}) {
  const say = useUiWords();
  if (!score) {
    if (!onCheck) return <span className="whitespace-nowrap text-xs text-fg-subtle"><UiText>No score yet</UiText></span>;
    return (
      <button
        type="button"
        disabled={checking}
        onClick={onCheck}
        title={say("Check this number's courier record with Steadfast")}
        className="inline-flex min-h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-xs font-medium text-fg-muted ring-1 ring-inset ring-line transition-colors duration-fast ease-smooth hover:text-fg hover:ring-line-strong disabled:opacity-50"
      >
        <ShieldCheck size={12} aria-hidden="true" />
        <UiText>{checking ? "Checking…" : "Check score"}</UiText>
      </button>
    );
  }
  return <ScoredTrustBadge score={score} history={history} onCheck={onCheck} checking={checking} />;
}

function ScoredTrustBadge({ score, history, onCheck, checking }: { score: DeliveryScore; history?: { delivered: number; partial?: number; refused: number } | null; onCheck?: () => void; checking: boolean }) {
  const say = useUiWords();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const t = courierTrust({ score, history });
  const Icon = TRUST_ICON[t.level];
  // The count is every courier together, the same parcels the % is worked out from: "67% · 1/1" set an all-courier rate
  // beside the Steadfast count alone (audit 2026-12-24). Under 5 parcels the % leans on the usual rate (1 of 3 delivered
  // read 63%), so a thin record shows only its count; the % joins once there is enough history to stand on.
  const delivered = (t.courier?.delivered ?? 0) + (t.others?.delivered ?? 0);
  const parcels = (t.courier?.parcels ?? 0) + (t.others?.parcels ?? 0);
  const label = t.pct === null || parcels === 0 ? COURIER_TRUST_LEVEL_LABEL[t.level] : parcels < 5 ? `${delivered}/${parcels} delivered` : `${t.pct}% · ${delivered}/${parcels}`;
  return (
    <>
    <button
      ref={anchor}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation();
        setOpen((v) => !v);
      }}
      className={cn(
        "tap-target relative inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-px text-xs font-semibold tabular-nums transition-shadow duration-fast ease-smooth hover:ring-1 hover:ring-inset hover:ring-line-strong",
        t.level === "SAFE" && "bg-success-100 text-success-fg",
        t.level === "WATCH" && "bg-warning-100 text-warning-fg",
        t.level === "RISKY" && "bg-danger-100 text-danger-fg",
        t.level === "NEW" && "bg-info-100 text-info-fg",
        t.level === "UNCHECKED" && "bg-surface-hover text-fg",
      )}
      title={trustSummary(t, score.checkedAt, say)}
      data-testid="courier-trust-badge"
      data-level={t.level}
    >
      <span className="sr-only">{say("Courier record: {level},").replace("{level}", say(COURIER_TRUST_LEVEL_LABEL[t.level]))} </span>
      <UiText>{label}</UiText>
      {t.reports.count > 0 && (
        <span className="ml-0.5 inline-flex h-1.5 w-1.5 rounded-full bg-danger-solid" aria-label={say(`${t.reports.count} fraud report${t.reports.count === 1 ? "" : "s"}`)} />
      )}
    </button>
    <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} sheetOnPhone aria-label={say("Courier record")} className="w-80 max-w-[calc(100vw-1.5rem)] p-3">
      <div className="flex items-start gap-2" data-testid="courier-trust-details">
        <span className={cn("mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", TRUST_TONE[t.level].tile)}>
          <Icon size={15} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-fg"><UiText>{COURIER_TRUST_LEVEL_LABEL[t.level]}</UiText></p>
          <p className="text-sm text-fg-muted"><UiText>{COURIER_TRUST_ADVICE_TEXT[t.advice]}</UiText></p>
        </div>
      </div>
      {t.reasons.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-fg-muted">
          {t.reasons.map((r) => (
            <li key={r}>{courierReason(say, r)}</li>
          ))}
        </ul>
      )}
      <CourierBreakdown t={t} compact className="mt-2 border-t border-line-subtle pt-1" />
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-fg-subtle">
        <span>{score.checkedAt ? say("Checked {when}").replace("{when}", say(timeAgo(score.checkedAt))) : ""}</span>
        {onCheck && (
          <Button variant="ghost" size="sm" disabled={checking} onClick={onCheck}>
            <RefreshCw size={13} aria-hidden="true" className={cn(checking && "animate-spin motion-reduce:animate-none")} />
            {checking ? "Checking…" : "Check again"}
          </Button>
        )}
      </div>
    </Popover>
    </>
  );
}

/** Delivered vs returned, in proportion; grows in on first paint. */
function ParcelBar({ delivered, returned }: { delivered: number; returned: number }) {
  const say = useUiWords();
  const all = delivered + returned;
  if (!all) return null;
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-hover" role="img" aria-label={say(`${delivered} delivered, ${returned} returned`)}>
      <div className="h-full bg-success-solid transition-[width] duration-slow ease-smooth" style={{ width: `${(delivered / all) * 100}%` }} />
      <div className="h-full bg-danger-solid transition-[width] duration-slow ease-smooth" style={{ width: `${(returned / all) * 100}%` }} />
    </div>
  );
}

/** One headline figure of the phone's parcels across every courier. */
function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-accent/[0.03] px-3 py-2">
      <dt className="truncate text-caption font-medium text-fg-muted"><UiText>{label}</UiText></dt>
      <dd className={cn("mt-0.5 font-display text-xl leading-tight tracking-tight tabular-nums text-fg", tone)}>{value}</dd>
    </div>
  );
}

/** Tone of a delivered share: the same three bands the verdict uses for a rate. */
const rateTone = (pct: number) => (pct >= 80 ? "text-success-fg" : pct < 50 ? "text-danger-fg" : "text-warning-fg");

/**
 * Every courier's parcels for the phone as one table (2026-12-21, the owner: "which courier, what happened, all of it
 * laid out"): Steadfast first with its own exact answer, then each other courier that holds parcels, and one line for
 * all of them. A courier with nothing known is not listed — an empty answer is "not known", never a clean record.
 */
export function CourierBreakdown({ t, className, compact = false }: { t: CourierTrust; className?: string; /** A narrow host (the check under New order's phone field): no Total column. */ compact?: boolean }) {
  const say = useUiWords();
  const rows = [
    ...(t.courier ? [{ name: "Steadfast", delivered: t.courier.delivered, returned: t.courier.returned, approx: !t.courier.exact }] : []),
    ...(t.others?.couriers ?? []).map((c) => ({ name: c.name, delivered: c.delivered, returned: c.returned, approx: false })),
  ];
  if (!rows.length) return null;
  const all = rows.reduce((acc, r) => ({ delivered: acc.delivered + r.delivered, returned: acc.returned + r.returned }), { delivered: 0, returned: 0 });
  const approx = rows.some((r) => r.approx);
  const head = "py-1.5 pl-2 text-right text-caption font-medium text-fg-muted";
  const num = "whitespace-nowrap py-1.5 pl-2 text-right";
  // One row's four figures (shown) and the same as a sentence (read out): the grid's columns carry no table semantics.
  const cells = (name: string, r: { delivered: number; returned: number; approx: boolean }, strong = false) => {
    const parcels = r.delivered + r.returned;
    const pct = Math.round((r.delivered / Math.max(1, parcels)) * 100);
    const about = r.approx ? "~" : "";
    return (
      <>
        <span className="sr-only">
          {name}: <UiText>{r.approx ? "about " : ""}{parcels} parcels, {r.delivered} delivered, {r.returned} returned, {pct}% success.</UiText>
        </span>
        <span aria-hidden="true" className={cn("min-w-0 truncate py-1.5 text-sm text-fg", strong ? "font-semibold" : "font-medium")}>
          {name}
        </span>
        {!compact && (
          <span aria-hidden="true" className={cn(num, "text-fg", strong && "font-semibold")}>
            {about}
            {formatCount(parcels)}
          </span>
        )}
        <span aria-hidden="true" className={cn(num, r.delivered ? "text-success-fg" : "text-fg-subtle", strong && "font-semibold")}>
          {about}
          {formatCount(r.delivered)}
        </span>
        <span aria-hidden="true" className={cn(num, r.returned ? "text-danger-fg" : "text-fg-subtle", strong && "font-semibold")}>
          {about}
          {formatCount(r.returned)}
        </span>
        <span aria-hidden="true" className={cn(num, "font-semibold", rateTone(pct))}>
          {pct}%
        </span>
      </>
    );
  };
  const about = approx ? "~" : "";
  const table = (
    <div className={compact ? className : undefined} data-testid="courier-breakdown">
      {/* One grid for every row, so the columns line up (the same build as the check history below). */}
      <ul className={cn("grid items-baseline text-xs tabular-nums", compact ? "grid-cols-[minmax(4rem,1fr)_auto_auto_auto]" : "grid-cols-[minmax(4rem,1fr)_auto_auto_auto_auto]")}>
        <li className="contents" aria-hidden="true">
          <span className="py-1.5 text-caption font-medium text-fg-muted"><UiText>Courier</UiText></span>
          {!compact && <span className={head}><UiText>Total</UiText></span>}
          <span className={head}><UiText>Delivered</UiText></span>
          <span className={head}><UiText>Returned</UiText></span>
          <span className={head}><UiText>Rate</UiText></span>
        </li>
        {rows.map((r) => (
          <li key={r.name} className="contents" data-courier={r.name}>
            <span className="col-span-full border-t border-line-subtle" aria-hidden="true" />
            {cells(r.name, r)}
            <span className="col-span-full pb-2" aria-hidden="true">
              <ParcelBar delivered={r.delivered} returned={r.returned} />
            </span>
          </li>
        ))}
        {rows.length > 1 && (
          <li className="contents" data-courier="all">
            <span className="col-span-full border-t border-line" aria-hidden="true" />
            {cells(say("All"), { ...all, approx }, true)}
          </li>
        )}
      </ul>
      {approx && <p className="pb-1.5 text-caption text-fg-subtle"><UiText>~ Steadfast gave a rate and a range for this number, so its counts are estimates.</UiText></p>}
    </div>
  );
  if (compact) return table;
  // The whole record first (what other shops' checkers lead with), then courier by courier.
  return (
    <div className={cn("space-y-2", className)}>
      <dl className="grid grid-cols-3 gap-2" data-testid="courier-totals">
        <Stat label="Parcels" value={about + formatCount(all.delivered + all.returned)} />
        <Stat label="Delivered" value={about + formatCount(all.delivered)} tone={all.delivered ? "text-success-fg" : undefined} />
        <Stat label="Returned" value={about + formatCount(all.returned)} tone={all.returned ? "text-danger-fg" : undefined} />
      </dl>
      {table}
    </div>
  );
}

/** Past checks' success rate, oldest → newest, as a small line; nothing with fewer than two rated checks. */
function Trend({ checks }: { checks: CourierCheckPoint[] }) {
  const points = checks.filter((c) => c.successRate !== null).slice(0, 12).reverse();
  if (points.length < 2) return null;
  const first = points[0]!;
  const last = points.at(-1)!;
  const delta = Math.round(last.successRate! - first.successRate!);
  const W = 88;
  const H = 24;
  const ys = points.map((p) => p.successRate!);
  const lo = Math.min(...ys, 50);
  const hi = Math.max(...ys, 100);
  const path = points
    .map((p, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * W).toFixed(1)},${(H - 2 - ((p.successRate! - lo) / Math.max(1, hi - lo)) * (H - 4)).toFixed(1)}`)
    .join(" ");
  const Icon = delta < 0 ? TrendingDown : TrendingUp;
  return (
    <div className="flex items-center justify-between gap-3 text-xs text-fg-muted" data-testid="courier-trend">
      <span className="flex items-center gap-1.5">
        <Icon size={13} className={delta < -4 ? "text-danger-fg" : delta > 4 ? "text-success-fg" : "text-fg-subtle"} aria-hidden="true" />
        <span className="tabular-nums">
          <UiText>{Math.round(first.successRate!)}% → {Math.round(last.successRate!)}% since {new Date(first.checkedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</UiText>
        </span>
      </span>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className={delta < -4 ? "text-danger-fg" : "text-fg-subtle"} aria-hidden="true">
        <path d={path} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** Every stored check of the phone, newest first: when, the rate, parcels and reports at the time. */
function CheckHistory({ checks }: { checks: CourierCheckPoint[] }) {
  if (checks.length < 2) return null;
  return (
    <details className="group border-t border-line-subtle pt-3" data-testid="courier-history">
      <summary className="cursor-pointer list-none text-xs font-semibold text-fg marker:hidden">
        <span className="underline-offset-2 group-hover:underline"><UiText>Check history ({checks.length})</UiText></span>
      </summary>
      {/* One grid for every row, so the columns line up; each row is a list item laid out by the grid. */}
      <ol className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_auto_auto] text-xs tabular-nums">
        {checks.map((c) => (
          <li key={c.checkedAt} className="contents">
            <span className="truncate border-t border-line-subtle py-1.5 text-fg-muted">
              {new Date(c.checkedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
            </span>
            <span className="whitespace-nowrap border-t border-line-subtle py-1.5 pl-3 text-right text-fg">
              {c.successRate === null ? "—" : `${Math.round(c.successRate)}%`}
            </span>
            <span className="whitespace-nowrap border-t border-line-subtle py-1.5 pl-3 text-right text-fg-subtle"><UiText>{formatCount(c.totalParcels)} parcels</UiText></span>
            <span className="whitespace-nowrap border-t border-line-subtle py-1.5 pl-3 text-right text-danger-fg">
              <UiText>{c.fraudReports > 0 ? `${formatCount(c.fraudReports)} reports` : ""}</UiText>
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** The order page's Courier record section. */
export function CourierRecordSection({
  order,
  canCheck,
  canAskAdvance,
  onCheck,
  checking,
}: {
  order: Order;
  /** orders.manage and the courier is connected. */
  canCheck: boolean;
  canAskAdvance: boolean;
  onCheck: () => void;
  checking: boolean;
}) {
  return (
    <CourierRecord
      score={order.deliveryScore ?? null}
      checks={order.courierChecks ?? []}
      riskOrderId={order.deletedAt ? null : order.id}
      advanceOrder={canAskAdvance ? order : null}
      canCheck={canCheck}
      onCheck={onCheck}
      checking={checking}
    />
  );
}

/** The Courier record card for any page that knows a phone's score: the order page and the customer page.
 * `riskOrderId`: an order of the phone, for this store's own history with it (by phone, so any of its orders does).
 * `advanceOrder`: the order an advance link would be for (null: no link offered). */
export function CourierRecord({
  score,
  checks,
  riskOrderId,
  advanceOrder,
  canCheck,
  onCheck,
  checking,
  notConnectedHint = true,
  showHistory = false,
}: {
  score: DeliveryScore | null;
  checks: CourierCheckPoint[];
  riskOrderId: string | null;
  advanceOrder: Order | null;
  canCheck: boolean;
  onCheck: () => void;
  checking: boolean;
  notConnectedHint?: boolean;
  /** List the past checks under the trend (the customer page). */
  showHistory?: boolean;
}) {
  const say = useUiWords();
  const { data } = useQuery({ queryKey: ["order-risk", [riskOrderId]], queryFn: () => getOrderRisk([riskOrderId!]), staleTime: 60_000, enabled: !!riskOrderId });
  const risk = riskOrderId ? data?.orders[riskOrderId] : undefined;
  const t = courierTrust({ score, history: risk?.history ?? null });
  const tone = TRUST_TONE[t.level];
  const Icon = TRUST_ICON[t.level];
  // This store's own reasons the courier part does not already say (e.g. a big first order, cancellations).
  const storeReasons = (risk?.reasons ?? []).filter((r) => !/^Courier success rate|^Refused|^New number|fraud reports? by other merchants$/.test(r));

  const recheck = canCheck ? (
    <IconButton variant="ghost" size="sm" aria-label={say("Check the courier record again")} title={say("Check again")} onClick={onCheck} disabled={checking} data-testid="courier-recheck">
      <RefreshCw size={14} className={cn(checking && "animate-spin")} aria-hidden="true" />
    </IconButton>
  ) : null;

  return (
    <DetailSection
      title="Courier record"
      icon={ShieldCheck}
      testId="courier-record"
      actions={
        score ? (
          <>
            <span className="text-xs text-fg-subtle"><UiText>{timeAgo(score.checkedAt)}</UiText></span>
            {recheck}
          </>
        ) : canCheck && t.level !== "UNCHECKED" ? (
          <Button size="sm" variant="outline" onClick={onCheck} loading={checking} data-testid="courier-check">
            <ShieldCheck size={14} aria-hidden="true" />
            Check Steadfast
          </Button>
        ) : null
      }
    >
      {!score && t.level === "UNCHECKED" ? (
        <div className="flex flex-wrap items-center justify-between gap-3" data-level="UNCHECKED">
          <div className="flex min-w-0 items-center gap-3">
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", tone.tile)}>
              <ShieldQuestion size={18} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-fg"><UiText>Not checked yet</UiText></p>
              <p className="text-xs text-fg-muted"><UiText>One Steadfast lookup: parcels across all shops and any fraud reports.</UiText></p>
            </div>
          </div>
          {canCheck ? (
            <Button size="sm" onClick={onCheck} loading={checking} data-testid="courier-check">
              <ShieldCheck size={14} aria-hidden="true" />
              Check courier record
            </Button>
          ) : notConnectedHint ? (
            <span className="text-xs text-fg-subtle"><UiText>Connect Steadfast in Settings › Integrations to check.</UiText></span>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4" data-level={t.level}>
          {/* Verdict */}
          <div className="flex items-start gap-3">
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone.tile)}>
              <Icon size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Badge variant={TRUST_VARIANT[t.level]} dot>
                  <UiText>{COURIER_TRUST_LEVEL_LABEL[t.level]}</UiText>
                </Badge>
                {t.lowData && t.pct !== null && <span className="text-xs text-fg-subtle"><UiText>Little history</UiText></span>}
              </div>
              <p className="mt-1 text-sm font-medium text-fg"><UiText>{COURIER_TRUST_ADVICE_TEXT[t.advice]}</UiText></p>
            </div>
            {t.pct !== null && (
              <div className="shrink-0 text-right">
                <p className={cn("font-display text-3xl leading-none tracking-tight tabular-nums", tone.text)} data-testid="courier-pct">
                  {t.pct}%
                </p>
                <p className="mt-1 text-caption text-fg-subtle"><UiText>likely delivered</UiText></p>
              </div>
            )}
          </div>

          {/* Every courier, all shops */}
          {(t.courier || t.others) && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-fg"><UiText>By courier · all shops</UiText></p>
              <CourierBreakdown t={t} />
            </div>
          )}
          {!t.courier && score && (
            <p className="rounded-lg bg-info-soft px-3 py-2 text-sm text-info-fg"><UiText>{t.others ? "No parcels with Steadfast yet." : "No parcels with any courier yet — a new buyer."}</UiText></p>
          )}

          {/* This store */}
          {(t.store.delivered > 0 || t.store.refused > 0 || storeReasons.length > 0) && (
            <div className="space-y-1 border-t border-line-subtle pt-3 text-sm">
              <p className="text-xs font-semibold text-fg"><UiText>{t.store.delivered > 0 || t.store.refused > 0 ? "With this store" : showHistory ? "Latest order" : "About this order"}</UiText></p>
              {(t.store.delivered > 0 || t.store.refused > 0) && (
                <p className="text-fg">
                  <UiText><span className="tabular-nums">{formatCount(t.store.delivered)}</span> delivered</UiText>
                  {t.store.refused > 0 && (
                    <span className="text-danger-fg">
                      {" "}
                      <UiText>· <span className="tabular-nums">{formatCount(t.store.refused)}</span> refused</UiText>
                    </span>
                  )}
                  {risk?.trusted && <span className="text-success-fg"> <UiText>· a known good customer</UiText></span>}
                </p>
              )}
              {storeReasons.map((r) => (
                <p key={r} className="text-warning-fg">
                  {courierReason(say, r)}
                </p>
              ))}
            </div>
          )}

          {/* Reports */}
          {score &&
            (t.reports.count > 0 ? (
              <div className="rounded-lg border border-danger-100 bg-danger-soft px-3 py-2.5" data-testid="courier-reports">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-danger-fg">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <UiText>{formatCount(t.reports.count)} fraud report{t.reports.count === 1 ? "" : "s"} by other merchants</UiText>
                </p>
                {t.reports.categories.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={say("Report categories")}>
                    {t.reports.categories.map((c) => (
                      <li key={c.name}>
                        <Badge variant="danger" className="bg-surface ring-1 ring-inset ring-danger-100">
                          {c.name}
                          {c.count !== null && <span className="tabular-nums opacity-70">×{c.count}</span>}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1.5 text-xs text-danger-fg/80">
                  {t.reports.doubtful && <><UiText>Steadfast marks these reports as doubtful.</UiText> </>}
                  <UiText>Steadfast shares the number and kind of reports, not what was written.</UiText>
                </p>
              </div>
            ) : (
              <p className="flex items-center gap-1.5 text-sm text-success-fg">
                <CheckCircle2 size={14} aria-hidden="true" />
                <UiText>No fraud reports</UiText>
              </p>
            ))}

          <Trend checks={checks} />
          {showHistory && <CheckHistory checks={checks} />}

          {advanceOrder && (t.level === "RISKY" || t.store.refused > 0) && (
            <AdvanceAsk order={advanceOrder} className="rounded-lg bg-accent/[0.03] px-3 py-2.5 text-fg" />
          )}
        </div>
      )}
    </DetailSection>
  );
}
