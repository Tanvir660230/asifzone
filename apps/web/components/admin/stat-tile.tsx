import type { ReactNode } from "react";
import { MetricCard, MetricCardSkeleton } from "@/components/admin/metric-card";

interface StatTileProps {
  label: string;
  value: string;
  /** Kept for callers; the console's number card draws no icon (owner, 2026-12-04: one card, colour only for news). */
  icon?: ReactNode;
  /** "warning" marks a number that waits on someone (an amber dot). "accent" is kept for callers and draws as default. */
  tone?: "default" | "warning" | "accent";
  /** Percent change vs. the prior period, e.g. from computeTrend() — omit when no baseline exists (e.g. pending orders). */
  trendPct?: number | null;
  /** Makes the whole tile a link to the list behind the number (e.g. "Pending" → the orders list filtered to pending). */
  href?: string;
  /** Alternative to `href` for a tile that opens something in place (e.g. a drawer). */
  onClick?: () => void;
  /** One quiet line under the number. */
  detail?: ReactNode;
}

/** A KPI tile: the console's one number card (MetricCard), kept under this name for the pages that use it. */
export function StatTile({ label, value, tone = "default", trendPct, href, onClick, detail }: StatTileProps) {
  return <MetricCard label={label} value={value} detail={detail} trendPct={trendPct} tone={tone === "warning" ? "attention" : "default"} href={href} onClick={onClick} />;
}

/** Matches the number card's shape so the KPI grid doesn't reflow when the query resolves. */
export function StatTileSkeleton() {
  return <MetricCardSkeleton />;
}
