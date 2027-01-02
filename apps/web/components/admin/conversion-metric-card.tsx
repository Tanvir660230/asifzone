import type { ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

interface ConversionMetricCardProps {
  label: string;
  value: string;
  caption?: string;
  /** Kept for callers; the number card draws no icon. */
  icon?: ReactNode;
  tone?: "default" | "warning" | "accent";
  /** 0-100 — renders a fill bar under the value, for rate-based metrics (conversion, bounce). */
  pct?: number;
  /** Renders a trend instead of a bar, for non-rate metrics (e.g. average order value). */
  trendPct?: number | null;
}

/** The bar carries the tone (and an amber dot for "warning"); the rest is the console's number card. */
const TONE = {
  default: { bar: "bg-accent" },
  warning: { bar: "bg-warning-solid" },
  accent: { bar: "bg-accent" },
};

export function ConversionMetricCard({ label, value, caption, tone = "default", pct, trendPct }: ConversionMetricCardProps) {
  const t = TONE[tone];
  const hasTrend = trendPct !== null && trendPct !== undefined && Number.isFinite(trendPct);
  const isUp = hasTrend && trendPct! >= 0;

  return (
    // The console's number card (components/admin/metric-card.tsx) with a fill bar for a rate; no corner icon.
    <Card className="flex h-full flex-col rounded-xl p-4">
      <div className="flex items-center gap-1.5">
        {tone === "warning" && <span className="h-2 w-2 shrink-0 rounded-full bg-warning-solid" aria-hidden />}
        <p className="min-w-0 flex-1 truncate text-sm font-medium text-fg-muted"><UiText>{label}</UiText></p>
      </div>

      <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
        <p className="text-2xl font-semibold leading-none tracking-tight tabular-nums text-fg">{value}</p>
        {hasTrend && (
          <span className={cn("flex shrink-0 items-center gap-0.5 text-xs font-semibold", isUp ? "text-success-fg" : "text-danger-fg")}>
            {isUp ? <TrendingUp size={13} aria-hidden /> : <TrendingDown size={13} aria-hidden />}
            {Math.abs(trendPct!).toFixed(0)}%
          </span>
        )}
      </div>
      {caption && <p className="mt-2.5 text-xs text-fg-muted"><UiText>{caption}</UiText></p>}

      {pct !== undefined && (
        <div className="mt-auto pt-4">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-accent/[0.06]">
            <div className={cn("h-full rounded-full transition-[width] duration-slow ease-smooth", t.bar)} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
          </div>
        </div>
      )}
    </Card>
  );
}
