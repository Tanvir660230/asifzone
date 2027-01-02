import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Sparkline } from "./sparkline";
import { UiText } from "@/components/ui/ui-text";

interface MetricCardProps {
  label: string;
  /** Already formatted (formatPrice, a count…). The card never computes a business number (Blueprint V2 §J8). */
  value: string;
  /** One quiet line under the value: what the number covers, or a related figure. */
  detail?: ReactNode;
  /** Percent change vs. the comparison period — omit when no baseline exists. */
  trendPct?: number | null;
  /** Names the comparison for the trend chip ("vs last 30 days"). */
  trendLabel?: string;
  /** A small series drawn under the value (oldest first). */
  sparkline?: number[];
  /** `attention`: the number is waiting on someone (> 0 callers only) — an amber dot, nothing louder. */
  tone?: "default" | "attention";
  href?: string;
  onClick?: () => void;
  className?: string;
}

/** The admin's one number card (owner, 2026-12-04: one look for one job; StatTile and the Stock and Profit figures draw
 * through it): label, one big number, one quiet line. White, hairline-bordered, no icon, no lift; colour only when
 * something waits (an amber dot) or moves (the trend). A sparkline sits beside the number, so every card in a row has
 * the same short height. Clickable when it leads to the list or report behind the number. */
export function MetricCard({ label, value, detail, trendPct, trendLabel, sparkline, tone = "default", href, onClick, className }: MetricCardProps) {
  const hasTrend = trendPct !== null && trendPct !== undefined && Number.isFinite(trendPct);
  const up = hasTrend && trendPct! >= 0;
  const interactive = Boolean(href || onClick);
  const tileKind = "";
  const spark = sparkline && sparkline.length > 1 ? sparkline : null;

  const body = (
    <div
      data-stat-tile={tileKind}
      className={cn(
        "group flex h-full flex-col rounded-xl border border-line bg-surface p-4 shadow transition-colors duration-fast ease-smooth",
        interactive && "hover:border-line-strong",
        className,
      )}
    >
      <div className="flex items-start gap-1.5">
        {tone === "attention" && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warning-solid" aria-hidden />}
        <p className="line-clamp-2 text-sm font-medium text-fg-muted"><UiText>{label}</UiText></p>
        {interactive && <ChevronRight size={14} className="ml-auto mt-0.5 shrink-0 text-line-strong transition-colors group-hover:text-fg-muted" aria-hidden />}
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p title={value} className="min-w-0 truncate text-2xl font-semibold leading-none tracking-tight tabular-nums text-fg"><UiText>{value}</UiText></p>
        {spark && <Sparkline data={spark} className="h-7 w-20 shrink-0 text-accent" />}
      </div>
      {(hasTrend || detail) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
          {hasTrend && (
            <span className={cn("inline-flex items-center gap-0.5 font-semibold", up ? "text-success-fg" : "text-danger-fg")}>
              {up ? <TrendingUp size={13} aria-hidden /> : <TrendingDown size={13} aria-hidden />}
              {Math.abs(trendPct!).toFixed(0)}%
              <span className="sr-only"><UiText>{up ? "up" : "down"}</UiText></span>
            </span>
          )}
          {hasTrend && trendLabel && <span><UiText>{trendLabel}</UiText></span>}
          {detail && <span className="line-clamp-2 min-w-0 sm:line-clamp-none sm:truncate"><UiText>{detail}</UiText></span>}
        </div>
      )}
    </div>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-label={`${label}: ${value}`} data-stat-tile={tileKind} className="block h-full w-full rounded-xl text-left">
        {body}
      </button>
    );
  }
  if (href) {
    return (
      <Link data-stat-tile={tileKind} href={href} aria-label={`${label}: ${value}`} className="block h-full rounded-xl">
        {body}
      </Link>
    );
  }
  return body;
}

/** Same footprint as a MetricCard, so the grid doesn't jump when data arrives. */
export function MetricCardSkeleton({ className }: { className?: string }) {
  return (
    <div data-stat-tile="" className={cn("ui-card p-4", className)} aria-hidden>
      <div className="h-3.5 w-24 rounded ui-skeleton" />
      <div className="mt-3 h-7 w-28 rounded ui-skeleton" />
      <div className="mt-3 h-3 w-20 rounded ui-skeleton" />
    </div>
  );
}

/** A row of small live figures inside one card, divided by hairlines — for numbers that don't each deserve a card. */
export function MetricStrip({ items, className }: { items: { label: string; value: string; href?: string; onClick?: () => void }[]; className?: string }) {
  return (
    <div className={cn("ui-card grid grid-cols-1 divide-y divide-line-subtle sm:divide-x sm:divide-y-0", items.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3", className)}>
      {items.map((item) => {
        const inner = (
          <>
            <span className="text-sm text-fg-muted"><UiText>{item.label}</UiText></span>
            <span className="text-base font-semibold tabular-nums text-fg">{item.value}</span>
          </>
        );
        const cls = "flex items-center justify-between gap-3 px-5 py-3.5";
        if (item.onClick) {
          return (
            <button key={item.label} type="button" onClick={item.onClick} className={cn(cls, "text-left transition-colors hover:bg-accent/[0.02]")}>
              {inner}
            </button>
          );
        }
        if (item.href) {
          return (
            <Link key={item.label} href={item.href} className={cn(cls, "transition-colors hover:bg-accent/[0.02]")}>
              {inner}
            </Link>
          );
        }
        return (
          <div key={item.label} className={cls}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
