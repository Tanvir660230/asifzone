"use client";

import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/empty-state";
import * as targetsApi from "@/lib/api/targets";
import { formatBookDate, formatPriceWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MonthTargets } from "@/components/admin/targets/month-targets";
import { Sparkline } from "@/components/admin/sparkline";
import { getRevenueSeries } from "@/lib/api/admin-analytics";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const DOT: Record<targetsApi.ScorecardStatus, string> = {
  good: "bg-success-solid",
  watch: "bg-warning-solid",
  bad: "bg-danger-solid",
  neutral: "bg-line-strong",
};
const WORD: Record<targetsApi.ScorecardStatus, string> = { good: "Good", watch: "Watch", bad: "Needs attention", neutral: "" };

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthTitle(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * The one-page business scorecard (docs/superpowers/plans/2026-11-18-business-reports.md, Part 2): the month so far
 * beside the same number of days before, each figure coloured by a rule written under it, and where the money is now.
 * Prints as a one-page report (the console's chrome is hidden in print).
 */
export default function ScorecardView() {
  const current = targetsApi.monthOf();
  const [month, setMonth] = useState(current);
  const q = useQuery({ queryKey: targetsApi.scorecardKey(month), queryFn: () => targetsApi.getScorecard(month), staleTime: 60_000 });

  return (
    <div className="space-y-5" data-testid="scorecard">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <IconButton aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))} className="print:hidden">
            <ChevronLeft size={18} />
          </IconButton>
          <h2 className="ui-subheading min-w-[10rem] text-center">{monthTitle(month)}</h2>
          <IconButton aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= current} className="print:hidden">
            <ChevronRight size={18} />
          </IconButton>
        </div>
        <Button variant="outline" size="sm" onClick={() => window.print()} className="print:hidden" aria-label="Print or save as PDF">
          <Printer size={14} aria-hidden /> <span className="max-sm:hidden"><UiText>Print / save as PDF</UiText></span>
        </Button>
      </div>

      {q.isError ? (
        <ErrorState onRetry={() => void q.refetch()} variant="bordered" />
      ) : !q.data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      ) : (
        <ScorecardBody data={q.data} targets={month === current ? <MonthTargets /> : null} />
      )}
    </div>
  );
}

/** `targets`: this month's targets, under the sentence (the targets card follows today's month only, so a past month has none). */
function ScorecardBody({ data, targets }: { data: targetsApi.Scorecard; targets: ReactNode }) {
  const t = useUiWords();
  const fmt = (f: Pick<targetsApi.ScorecardFigure, "unit">, v: number | null) => {
    if (v === null) return "—";
    if (f.unit === "money") return formatPriceWhole(v, data.currency);
    if (f.unit === "ratio") return `${(v * 100).toFixed(1)}%`;
    if (f.unit === "times") return `${v.toFixed(2)}×`;
    return Math.round(v).toLocaleString("en-IN");
  };
  const change = (f: targetsApi.ScorecardFigure) => {
    if (f.value === null || f.previous === null || f.previous === 0) return null;
    const pct = ((f.value - f.previous) / Math.abs(f.previous)) * 100;
    return `${pct >= 0 ? "+" : ""}${pct.toFixed(0)}%`;
  };

  // One sentence first (ChatGPT consultation 7): is the month going well, in the figures the owner checks at night.
  const fig = (key: string) => data.figures.find((f) => f.key === key);
  const lead = [fig("netSales"), fig("orders"), fig("profit")].filter((f): f is targetsApi.ScorecardFigure => Boolean(f));
  const verdict = lead.some((f) => f.status === "bad") ? "bad" : lead.some((f) => f.status === "watch") ? "watch" : lead.some((f) => f.status === "good") ? "good" : "neutral";
  const VERDICT = { good: "is on course", watch: "is a little behind", bad: "needs a look", neutral: "so far" } as const;
  const sales = fig("netSales");
  const orders = fig("orders");
  const profit = fig("profit");
  const moving = sales && sales.value ? sales : orders;
  const moved = moving ? change(moving) : null;
  const isCurrent = data.month === targetsApi.monthOf();
  const monthWord = monthTitle(data.month).split(" ")[0];

  // Delivered sales per day so far this month, as a line on the Net sales tile (design wave D13): the series is the
  // same realised net sales the tile adds up. Past months keep the plain tile; a line with no movement is left out.
  const daysSoFar = Math.max(1, Math.round((Date.parse(data.range.to) - Date.parse(data.range.from)) / 86_400_000) + 1);
  const series = useQuery({ queryKey: ["analytics", "revenue", daysSoFar], queryFn: () => getRevenueSeries(daysSoFar), enabled: isCurrent, staleTime: 5 * 60_000 });
  const salesLine = isCurrent ? series.data?.series.map((p) => p.revenue) : undefined;
  const salesMoves = !!salesLine && salesLine.length > 1 && salesLine.some((v) => v !== salesLine[0]);

  // What changed (ChatGPT consultation 7): the figures that moved most against the same days before, in words.
  const movers = data.figures
    .flatMap((f) => {
      if (f.value === null || f.previous === null || f.previous === 0) return [];
      const pct = ((f.value - f.previous) / Math.abs(f.previous)) * 100;
      return Math.abs(pct) >= 5 ? [{ f, pct }] : [];
    })
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
    .slice(0, 4);

  return (
    <>
      <div
        className={cn(
          "rounded-2xl px-4 py-3.5 text-base text-fg sm:px-5",
          verdict === "good" && "bg-success-soft",
          verdict === "watch" && "bg-warning-soft",
          verdict === "bad" && "bg-danger-soft",
          verdict === "neutral" && "bg-surface-hover",
        )}
        data-testid="scorecard-summary"
        data-verdict={verdict}
      >
        <span className="font-semibold"><UiText>{monthWord} {verdict === "neutral" && !isCurrent ? "" : VERDICT[verdict]}</UiText></span>
        {": "}
        {orders && <><UiText>{fmt(orders, orders.value)} orders</UiText></>}
        {sales && <><UiText>, {fmt(sales, sales.value)} net sales</UiText></>}
        {profit && profit.value !== null && <><UiText>, profit {fmt(profit, profit.value)}</UiText></>}
        {moved && moving && <UiText> — {moving.label.toLowerCase()} <span className="font-semibold tabular-nums">{moved}</span> on the same days before</UiText>}
        .
      </div>

      {targets}

      <p className="text-sm text-fg-muted">
        <UiText>{formatBookDate(data.range.from)} – {formatBookDate(data.range.to)}, compared with {formatBookDate(data.previousRange.from)} – {formatBookDate(data.previousRange.to)} (the same number of days just before).</UiText>
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {data.figures.map((f) => (
          <Card key={f.key} className="flex flex-col p-4 print:break-inside-avoid print:shadow-none" data-testid={`score-${f.key}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-fg-muted"><UiText>{f.label}</UiText></span>
              {f.status !== "neutral" && (
                <span className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted" title={t(f.rule)}>
                  <span className={cn("h-2 w-2 rounded-full", DOT[f.status])} aria-hidden />
                  {/* phones keep the dot; the word stays for screen readers */}
                  <span className="max-sm:sr-only"><UiText>{WORD[f.status]}</UiText></span>
                </span>
              )}
            </div>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-fg">{fmt(f, f.value)}</p>
            {f.key === "netSales" && salesMoves && salesLine && (
              <Sparkline data={salesLine} className="mt-2 h-8 w-full text-fg-muted" />
            )}
            <p className="mt-auto pt-2 text-xs text-fg-muted tabular-nums">
              {f.previous !== null ? (
                <>
                  <UiText>{fmt(f, f.previous)} before</UiText>{change(f) && <span className="ml-1 font-medium text-fg">{change(f)}</span>}
                </>
              ) : (
                <UiText>Nothing to compare with</UiText>
              )}
              {f.target !== null && <> <UiText>· target {fmt(f, f.target)}</UiText></>}
            </p>
          </Card>
        ))}
      </div>

      <section aria-label={t("What changed")} data-testid="scorecard-changes">
        <h3 className="ui-subheading mb-2"><UiText>What changed</UiText></h3>
        {movers.length ? (
          <ul className="ui-card divide-y divide-line-subtle p-0">
            {movers.map(({ f, pct }) => (
              <li key={f.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT[f.status])} aria-hidden />
                <span className="min-w-0 flex-1 text-fg">
                  <UiText>{f.label}</UiText> <UiText>{pct >= 0 ? "up" : "down"} <span className="font-semibold tabular-nums">{Math.abs(pct).toFixed(0)}%</span></UiText>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                  {fmt(f, f.previous)} → {fmt(f, f.value)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted"><UiText>Nothing moved more than 5% against the same days before.</UiText></p>
        )}
      </section>

      {data.money && (
        <section aria-label={t("Money now")}>
          <h3 className="ui-subheading mb-2"><UiText>Money now</UiText></h3>
          <div tabIndex={0} className="ui-card overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50">
            <dl className="flex min-w-max divide-x divide-line-subtle">
              {[
                ["Cash, bank and wallets", data.money.cash],
                ["Owed to you", data.money.owedToYou],
                ["You owe", data.money.youOwe],
                ["Stock, at cost", data.money.stock],
              ].map(([label, value]) => (
                <div key={label as string} className="min-w-[10rem] flex-1 px-4 py-3">
                  <dt className="text-xs text-fg-muted"><UiText>{label}</UiText></dt>
                  <dd className="mt-0.5 text-lg font-semibold tabular-nums text-fg">{formatPriceWhole(value as number, data.currency)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}

      <p className="text-xs text-fg-subtle">
        <UiText>Colours: a figure with a target follows the target (red when behind a steady pace through the month). Others compare with the same number of days before — green within 5 %, amber 5–15 % worse, red more than 15 % worse. A loss is always red; ad spend is shown, not judged.</UiText>
      </p>
    </>
  );
}
