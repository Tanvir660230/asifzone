import { z } from "zod";
import { METRIC_PRESETS, type MetricPreset } from "./metrics/business-time";
import { METRIC_GROUPINGS, metricDefinition, type MetricDefinition, type MetricGrouping } from "./metrics/registry";

/**
 * A report a person built on Reports › Custom, as its saved view keeps it: m=<figures,comma> p=<preset> g=<split by>
 * c=1 (compare with the period before). Without p the report follows the dates at the top of the page.
 */
export const REPORT_LIST_KEY = "reports";
export const REPORT_FIGURES_MAX = 8;

export interface ReportQuery {
  figures: string[];
  preset: MetricPreset | null;
  groupBy: MetricGrouping | null;
  compare: boolean;
}

/** The ways every one of these figures can be split (the server refuses the rest). */
export function commonGroupings(figures: readonly string[]): MetricGrouping[] {
  const defs = figures.map(metricDefinition).filter((d): d is MetricDefinition => Boolean(d));
  return defs.length ? METRIC_GROUPINGS.filter((g) => defs.every((d) => d.groupings.includes(g))) : [];
}

/** One value of a query string, without a browser (this package has no URLSearchParams). */
function valueOf(query: string, key: string): string {
  const part = query.replace(/^\?/, "").split("&").find((p) => p.startsWith(`${key}=`));
  try {
    return decodeURIComponent((part ?? "").slice(key.length + 1).replace(/\+/g, " "));
  } catch {
    return ""; // a typed address can hold anything
  }
}

/** Reads a saved or typed query string; figures that no longer exist are left out. */
export function readReportQuery(query: string): ReportQuery {
  const figures = [...new Set(valueOf(query, "m").split(","))].filter((k) => metricDefinition(k)?.status === "active").slice(0, REPORT_FIGURES_MAX);
  const groupBy = commonGroupings(figures).find((g) => g === valueOf(query, "g")) ?? null;
  return { figures, preset: METRIC_PRESETS.find((p) => p === valueOf(query, "p")) ?? null, groupBy, compare: valueOf(query, "c") === "1" && !groupBy };
}

/** When a saved report is sent: each morning, on Saturdays (the week's first day here, as the weekly report), or on the 1st. */
export const REPORT_TIMES = ["day", "week", "month"] as const;
export type ReportTime = (typeof REPORT_TIMES)[number];
export const REPORT_SCHEDULES_MAX = 5;
/** null stops it. */
export const reportScheduleSchema = z.object({ every: z.enum(REPORT_TIMES).nullable() });
export interface ReportScheduleRow {
  viewId: string;
  every: ReportTime;
}

/** Is a report with this timing sent on this business date (YYYY-MM-DD)? */
export function reportDue(every: ReportTime, date: string): boolean {
  if (every === "day") return true;
  if (every === "month") return date.endsWith("-01");
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 6;
}
