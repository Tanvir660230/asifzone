"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Search, XCircle, ShoppingBag, LogOut, Info } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { ConversionMetricCard } from "@/components/admin/conversion-metric-card";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { formatStoreDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";

type RangeOption = 7 | 30 | 90 | "all";
const RANGE_OPTIONS: RangeOption[] = [7, 30, 90, "all"];

export default function SearchAnalyticsPage() {
  const t = useUiWords();
  const [range, setRange] = useState<RangeOption>(30);
  const apiDays = range === "all" ? undefined : range;
  const legacyDays = range === "all" ? 365 : range;

  const { data: overview } = useQuery({ queryKey: ["bi-search-overview", legacyDays], queryFn: () => analyticsApi.getSearchAnalytics(legacyDays, 10) });
  const { data: trends } = useQuery({ queryKey: ["bi-search-trends"], queryFn: () => analyticsApi.getSearchTrends(10) });
  const { data: noResults } = useQuery({ queryKey: ["bi-search-no-result", apiDays], queryFn: () => analyticsApi.getNoResultSearches(apiDays, 20) });
  const { data: conversion } = useQuery({ queryKey: ["bi-search-conversion", apiDays], queryFn: () => analyticsApi.getSearchConversion(apiDays) });
  const { data: audience } = useQuery({ queryKey: ["bi-search-audience", apiDays], queryFn: () => analyticsApi.getSearchAudience(apiDays) });
  const { data: cities } = useQuery({ queryKey: ["bi-search-cities", apiDays], queryFn: () => analyticsApi.getSearchesByCity(apiDays, 8) });

  const trendItems: RankedBarListItem[] = (trends?.queries ?? []).map((t, i) => ({
    key: `${t.query}-${i}`,
    label: t.query,
    value: t.recentCount,
    valueLabel: `${t.recentCount} (${t.growthPct >= 0 ? "+" : ""}${t.growthPct.toFixed(0)}%)`,
  }));

  const cityItems: RankedBarListItem[] = (cities?.cities ?? []).map((c, i) => ({
    key: `${c.city}-${i}`,
    label: c.city,
    value: c.sessions,
    valueLabel: c.sessions.toLocaleString(DISPLAY_LOCALE),
  }));

  const deviceItems: RankedBarListItem[] = (audience?.devices ?? []).map((d, i) => ({
    key: `${d.device}-${i}`,
    label: t(d.device),
    value: d.sessions,
    valueLabel: d.sessions.toLocaleString(DISPLAY_LOCALE),
  }));

  const customerTypeItems: RankedBarListItem[] = audience
    ? [
        { key: "guest", label: t("Guest"), value: audience.guest, valueLabel: audience.guest.toLocaleString(DISPLAY_LOCALE) },
        { key: "logged-in", label: t("Logged in"), value: audience.loggedIn, valueLabel: audience.loggedIn.toLocaleString(DISPLAY_LOCALE) },
      ]
    : [];

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="ui-heading"><UiText>Search analytics</UiText></h2>
          <p className="mt-1 text-sm text-fg-muted"><UiText>What shoppers type, what the catalog can&apos;t answer, and where it leads.</UiText></p>
        </div>
        <div className="inline-flex shrink-0 items-center gap-0.5 self-start rounded-full border border-line-subtle bg-surface-muted/60 p-1">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt}
              onClick={() => setRange(opt)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-200 ease-smooth",
                range === opt ? "bg-accent text-accent-fg shadow-sm" : "text-fg-muted hover:text-fg",
              )}
            >
              <UiText>{opt === "all" ? "All" : `${opt}D`}</UiText>
            </button>
          ))}
        </div>
      </div>

      {/* Overview — reuses the existing getSearchAnalytics endpoint, not rebuilt here. */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Overview</UiText></h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          {!overview ? (
            Array.from({ length: 3 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Total Searches" value={overview.totalSearches.toLocaleString(DISPLAY_LOCALE)} icon={<Search size={18} />} />
              <ConversionMetricCard
                label="Zero-Result Rate"
                value={`${overview.zeroResultRate.toFixed(1)}%`}
                icon={<XCircle size={18} />}
                pct={overview.zeroResultRate}
                tone={overview.zeroResultRate > 20 ? "warning" : "default"}
              />
              <StatTile label="Zero-Result Searches" value={overview.zeroResultSearches.toLocaleString(DISPLAY_LOCALE)} icon={<XCircle size={18} />} />
            </>
          )}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Popular queries</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={(overview?.topQueries ?? []).map((q, i) => ({ key: `${q.query}-${i}`, label: q.query, value: q.count, valueLabel: q.count.toLocaleString(DISPLAY_LOCALE) }))}
              emptyLabel="No searches recorded yet for this range."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Trending queries (7d vs prior 7d)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={trendItems} emptyLabel="Not enough search history yet to detect a trend." />
          </CardContent>
        </Card>
      </section>

      {/* No-result / misspelled / suggestions — one table serves all three, since they're the
          same underlying rows viewed once. */}
      <section>
        <Card>
          <CardHeader>
            <CardTitle><UiText>No-result searches &amp; suggestions</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!noResults || noResults.queries.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No zero-result searches for this range.</UiText></p>
            ) : (
              <Table className="min-w-[640px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Query</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Times searched</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Last searched</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Suggested instead</UiText></th>
                    <th className="pb-2 text-right"><UiText>Fix</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {noResults.queries.map((row) => (
                    <tr key={row.query} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-medium text-fg">{row.query}</td>
                      <td className="py-2 pr-4 text-fg-muted">{row.count}</td>
                      <td className="py-2 pr-4 text-fg-muted">{formatStoreDate(row.lastSearchedAt)}</td>
                      <td className="py-2">
                        {row.suggestion ? (
                          <span className="rounded-full bg-info-soft px-2 py-0.5 text-xs font-medium text-info-fg">{row.suggestion}</span>
                        ) : (
                          <span className="text-fg-subtle">—</span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <Link
                          href={`/admin/catalog/search-synonyms?add=${encodeURIComponent(row.query)}`}
                          className="whitespace-nowrap text-xs font-medium text-info-fg hover:underline"
                        >
                          <UiText>Add synonym</UiText>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Search → outcome */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Where Searches Lead</UiText></h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          {!conversion ? (
            Array.from({ length: 2 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <ConversionMetricCard
                label="Searches Leading to Purchase"
                value={`${conversion.purchaseRatePct.toFixed(1)}%`}
                caption={`${conversion.purchasedSessions.toLocaleString(DISPLAY_LOCALE)} of ${conversion.searchSessions.toLocaleString(DISPLAY_LOCALE)} correlated search sessions`}
                icon={<ShoppingBag size={18} />}
                pct={conversion.purchaseRatePct}
                tone="accent"
              />
              <ConversionMetricCard
                label="Searches Leading to Exit"
                value={`${conversion.exitRatePct.toFixed(1)}%`}
                caption={`${conversion.exitedSessions.toLocaleString(DISPLAY_LOCALE)} left right after searching`}
                icon={<LogOut size={18} />}
                pct={conversion.exitRatePct}
                tone={conversion.exitRatePct > 40 ? "warning" : "default"}
              />
            </>
          )}
        </div>
      </section>

      {/* Search audience */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Searches by device</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={deviceItems} emptyLabel="No correlated search sessions yet." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Searches by customer type</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={customerTypeItems} emptyLabel="No correlated search sessions yet." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Searches by city</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={cityItems} emptyLabel="No location data yet." />
          </CardContent>
        </Card>
      </section>

      <Card className="flex items-start gap-3 border-info-100 bg-info-soft/60 p-4">
        <Info size={18} className="mt-0.5 shrink-0 text-info-fg" />
        <p className="text-sm text-info-fg">
          <UiText>The two parts above (where searches lead, and who searched) count only the searches that could be tied to a visit, not every
          search recorded.</UiText>
        </p>
      </Card>
    </div>
  );
}
