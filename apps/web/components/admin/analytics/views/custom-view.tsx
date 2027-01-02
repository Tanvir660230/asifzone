"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarX, Download, FileBarChart, Plus, X } from "lucide-react";
import { commonGroupings, DISPLAY_LOCALE, METRIC_DEFINITIONS, METRIC_PRESETS, metricDefinition, readReportQuery, REPORT_FIGURES_MAX, REPORT_LIST_KEY, type MetricDefinition, type MetricGrouping } from "@clothing-brand/shared";
import { useBiDateRange } from "@/components/admin/bi-date-range-context";
import { ViewBar, type ListView } from "@/components/admin/filters/view-bar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import * as metricsApi from "@/lib/api/metrics";
import { ReportScheduleRow } from "@/components/admin/analytics/report-schedule-row";
import { formatCount, formatPrice } from "@/lib/format";
import { URL_STATE_EVENT } from "@/hooks/use-url-state";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { splitLabel } from "@/lib/admin/split-label";

/**
 * Reports › Custom (ERP OS W8): pick figures from the metrics registry, a period and a grouping; save it as a report (a
 * saved view of this page, yours or shared with the team). A report is only a definition — every number comes from the
 * server's metrics engine through GET /api/v1/metrics, which validates the keys, period and grouping. No query is ever
 * written here.
 *
 * URL: m=<keys,comma> p=<preset | "page"> g=<grouping> c=1 (compare with the period before).
 */
const ACTIVE = METRIC_DEFINITIONS.filter((d) => d.status === "active");

const PRESET_LABELS: Record<(typeof METRIC_PRESETS)[number], string> = {
  today: "Today", yesterday: "Yesterday", last_7_days: "Last 7 days", last_30_days: "Last 30 days", last_90_days: "Last 90 days",
  last_365_days: "Last 365 days", this_week: "This week", this_month: "This month", last_month: "Last month", this_year: "This year", lifetime: "All time",
};
const GROUP_LABELS: Record<MetricGrouping, string> = {
  day: "Day", month: "Month", year: "Year", payment_method: "Payment method", product: "Product", category: "Category", brand: "Brand", customer: "Customer",
  size: "Size", color: "Colour", district: "District", division: "Division", source: "Where they heard of us", weekday: "Day of the week", hour: "Hour of the day",
};

/** Starter reports every store has; saved ones sit beside them. */
const STARTERS: ListView[] = [
  { id: "starter-sales-month", label: "Sales by month", query: "g=month&m=realised_net_sales,orders_realised,aov&p=this_year" },
  { id: "starter-top-products", label: "Top products", query: "g=product&m=net_units_sold,net_merchandise_sales&p=last_30_days" },
  { id: "starter-payments", label: "Payment methods", query: "g=payment_method&m=orders_placed,payments_received&p=last_30_days" },
  { id: "starter-health", label: "Cancels & returns", query: "c=1&m=orders_placed,orders_cancelled,return_rate,refunds&p=last_30_days" },
  // The questions a clothing shop asks every week: what to restock, where parcels come back from, when to run ads.
  { id: "starter-sizes", label: "Sizes: sold & returned", query: "g=size&m=units_sold,units_returned,net_merchandise_sales&p=last_90_days" },
  { id: "starter-colours", label: "Colours: sold & returned", query: "g=color&m=units_sold,units_returned,net_merchandise_sales&p=last_90_days" },
  { id: "starter-districts", label: "Districts", query: "g=district&m=orders_placed,orders_cancelled,orders_realised,realised_net_sales&p=last_90_days" },
  { id: "starter-weekday", label: "Day of the week", query: "g=weekday&m=orders_placed,orders_cancelled,orders_realised&p=last_90_days" },
  { id: "starter-hour", label: "Hour of the day", query: "g=hour&m=orders_placed,orders_cancelled&p=last_30_days" },
];

function formatValue(def: MetricDefinition | undefined, v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (def?.unit === "money") return formatPrice(v);
  if (def?.unit === "ratio") return `${(v * 100).toLocaleString(DISPLAY_LOCALE, { maximumFractionDigits: 1 })}%`;
  return formatCount(v);
}

/** The report lives in React state and the address bar mirrors it (so it can be shared and saved as a view). Saved views
 * and Back change the address bar through the History API (view-bar.tsx); the page follows. Quick changes in a row are
 * never lost, because each builds on the state, not on an address bar the router may not have written yet. */
function readSearch() {
  return typeof window === "undefined" ? "" : window.location.search;
}

export default function CustomReportView() {
  const t = useUiWords();
  // Empty on the first render (server and browser agree), then the address bar once mounted.
  const [params, setParams] = useState(() => new URLSearchParams());
  // Controls wait for hydration, so a quick first pick is never dropped before React listens.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const follow = () => setParams((prev) => (prev.toString() === new URLSearchParams(readSearch()).toString() ? prev : new URLSearchParams(readSearch())));
    follow();
    setReady(true);
    window.addEventListener("popstate", follow);
    window.addEventListener(URL_STATE_EVENT, follow);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener(URL_STATE_EVENT, follow);
    };
  }, []);
  const { range } = useBiDateRange();

  // Read the way the server reads a saved report, so what is sent is what is on the screen.
  const { figures: keys, preset, groupBy, compare } = useMemo(() => readReportQuery(params.toString()), [params]);
  const groupings = commonGroupings(keys);

  function set(next: Record<string, string | null>) {
    const q = new URLSearchParams(params.toString());
    q.delete("view");
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === "") q.delete(k);
      else q.set(k, v);
    }
    q.sort();
    const qs = q.toString();
    setParams(q);
    window.history.replaceState(null, "", qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }

  const request: metricsApi.MetricsParams | null = keys.length
    ? {
        metrics: keys,
        ...(preset ? { preset } : { from: metricsApi.pickedDate(range.from), to: metricsApi.pickedDate(range.to) }),
        ...(groupBy ? { groupBy, limit: 50 } : {}),
        ...(compare ? { compare: "previous" as const } : {}),
      }
    : null;
  const q = useQuery({ queryKey: ["metrics", "custom", request], queryFn: () => metricsApi.getMetrics(request!), enabled: Boolean(request) });

  const remaining = ACTIVE.filter((d) => !keys.includes(d.key));

  return (
    <div className="space-y-5 max-sm:space-y-4">
      <ViewBar listKey={REPORT_LIST_KEY} systemViews={STARTERS} activeViewId={params.get("view") ?? ""} search={params.toString()} />

      <Card className="space-y-4 p-4" data-testid="custom-report-builder">
        <div className="space-y-2">
          <Label htmlFor="add-figure">Figures</Label>
          {keys.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label={t("Chosen figures")}>
              {keys.map((k) => (
                <li key={k}>
                  <button
                    type="button"
                    onClick={() => set({ m: keys.filter((x) => x !== k).join(",") })}
                    className="flex min-h-[32px] items-center gap-1 rounded-full border border-line px-3 text-sm text-fg hover:border-line-strong"
                    aria-label={t("Remove {figure}").replace("{figure}", t(metricDefinition(k)?.label ?? k))}
                    data-testid="custom-report-figure"
                  >
                    <UiText>{metricDefinition(k)?.label}</UiText> <X size={12} aria-hidden="true" className="text-fg-subtle" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {keys.length < REPORT_FIGURES_MAX && (
            <div className="flex items-center gap-2">
              <Plus size={16} aria-hidden="true" className="shrink-0 text-fg-subtle" />
              <Select id="add-figure" value="" disabled={!ready} onChange={(e) => e.target.value && set({ m: [...keys, e.target.value].join(",") })} className="flex-1">
                <option value="">{t(keys.length ? "Add another figure…" : "Choose a figure…")}</option>
                {remaining.map((d) => <option key={d.key} value={d.key}>{t(d.label)}</option>)}
              </Select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <div className="space-y-1.5">
            <Label htmlFor="report-period">Period</Label>
            <Select id="report-period" value={preset ?? "page"} disabled={!ready} onChange={(e) => set({ p: e.target.value === "page" ? null : e.target.value })}>
              <option value="page">{t("The dates at the top")}</option>
              {METRIC_PRESETS.map((p) => <option key={p} value={p}>{t(PRESET_LABELS[p])}</option>)}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="report-group">Split by</Label>
            <Select id="report-group" value={groupBy ?? ""} onChange={(e) => set({ g: e.target.value || null })} disabled={!ready || !groupings.length}>
              <option value="">{t(groupings.length || !keys.length ? "Nothing — totals only" : "These figures can't be split")}</option>
              {groupings.map((g) => <option key={g} value={g}>{t(GROUP_LABELS[g])}</option>)}
            </Select>
          </div>
        </div>
        {!groupBy && keys.length > 0 && (
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox checked={compare} onChange={(e) => set({ c: e.target.checked ? "1" : null })} />
            <UiText>Compare with the period before</UiText>
          </label>
        )}
        {keys.length > 0 && <ReportScheduleRow search={params.toString()} hasPeriod={preset !== null} />}
      </Card>

      {!request ? (
        <EmptyState icon={FileBarChart} variant="bordered" title="Build a report" description="Choose the figures you want, or start from one of the reports above. Save it to find it here again." />
      ) : q.isError ? (
        <ErrorState description="The report couldn't be worked out." onRetry={() => void q.refetch()} />
      ) : q.isLoading || !q.data ? (
        <Skeleton className="h-48 w-full" />
      ) : groupBy ? (
        <GroupedTable data={q.data} keys={keys} grouping={groupBy} />
      ) : (
        <Totals data={q.data} keys={keys} />
      )}
    </div>
  );
}

function Totals({ data, keys }: { data: metricsApi.MetricsResponse; keys: string[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="custom-report-totals">
      {keys.map((k) => {
        const def = metricDefinition(k);
        const change = data.previous?.changePct[k];
        return (
          <div key={k} className="ui-card p-4">
            <dt className="text-xs text-fg-muted"><UiText>{def?.label}</UiText></dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums text-fg">{formatValue(def, data.metrics[k]?.value)}</dd>
            {data.previous && (
              <dd className="mt-0.5 text-xs tabular-nums text-fg-muted">
                <UiText>{change === null || change === undefined ? "No earlier figure" : `${change > 0 ? "+" : ""}${change.toLocaleString(DISPLAY_LOCALE, { maximumFractionDigits: 1 })}% vs before`}</UiText>
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

function GroupedTable({ data, keys, grouping }: { data: metricsApi.MetricsResponse; keys: string[]; grouping: MetricGrouping }) {
  const t = useUiWords();
  const groupLabel = GROUP_LABELS[grouping];
  const rows = data.groups ?? [];
  function exportCsv() {
    const cell = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const head = [groupLabel, ...keys.map((k) => metricDefinition(k)?.label ?? k)].map(cell).join(",");
    const body = rows.map((r) => [cell(splitLabel((s) => s, grouping, r)), ...keys.map((k) => String(r.metrics[k] ?? ""))].join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([`${head}\n${body}\n`], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `report-${data.range.from}-${data.range.to}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  }
  if (!rows.length) return <EmptyState icon={CalendarX} variant="bordered" title="Nothing in this period" description="Try a longer period." />;
  return (
    <Card className="overflow-hidden p-0" data-testid="custom-report-table">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3">
        <p className="text-sm text-fg-muted tabular-nums"><UiText>{rows.length.toLocaleString(DISPLAY_LOCALE)} {rows.length === 1 ? "row" : "rows"}</UiText></p>
        <Button size="sm" variant="outline" onClick={exportCsv}><Download size={14} aria-hidden="true" /> CSV</Button>
      </div>
      <HScrollShadow>
        <Table>
          <TableHead>
            <tr>
              <TableHeaderCell>{groupLabel}</TableHeaderCell>
              {keys.map((k) => <TableHeaderCell key={k} align="right">{metricDefinition(k)?.label}</TableHeaderCell>)}
            </tr>
          </TableHead>
          <tbody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell className="min-w-36">{splitLabel(t, grouping, r)}</TableCell>
                {keys.map((k) => <TableCell key={k} align="right" className="whitespace-nowrap tabular-nums">{formatValue(metricDefinition(k), r.metrics[k])}</TableCell>)}
              </TableRow>
            ))}
          </tbody>
        </Table>
      </HScrollShadow>
    </Card>
  );
}
