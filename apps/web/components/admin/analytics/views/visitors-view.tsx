"use client";

import { useQuery } from "@tanstack/react-query";
import { Users, Repeat, Globe2, FileText, LogIn, Radio, Info, Flame, ShoppingBag } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { ConversionMetricCard } from "@/components/admin/conversion-metric-card";
import { TrafficHeatmap } from "@/components/admin/traffic-heatmap";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import * as biApi from "@/lib/api/bi";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { publicRuntimeConfig } from "@/lib/runtime-config";
import { formatDuration } from "@/lib/format";
import { useBiDateRange } from "@/components/admin/bi-date-range-context";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { channelName } from "@/lib/admin/sentence-words";

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function VisitorAnalyticsPage() {
  const t = useUiWords();
  // Driven by the shared BI date-range picker (app/admin/(shell)/bi/layout.tsx) rather than a
  // local pill picker — an explicit dateFrom/dateTo always wins over the legacy `days` lookback
  // (see resolveDateRange in analytics.service.ts), so `days` is left undefined everywhere below.
  const { range } = useBiDateRange();
  const rangeKey = `${range.from.toISOString()}:${range.to.toISOString()}`;

  const { data: overview } = useQuery({ queryKey: ["bi-overview-for-visitors"], queryFn: biApi.getExecutiveOverview });
  const { data: heatmap } = useQuery({ queryKey: ["analytics-traffic-heatmap"], queryFn: () => analyticsApi.getTrafficHeatmap(30) });
  const clarityEnabled = Boolean(publicRuntimeConfig().clarityId);
  const { data: funnel } = useQuery({
    queryKey: ["bi-visitors-funnel", rangeKey],
    queryFn: () => analyticsApi.getConversionFunnel(undefined, range.from, range.to),
  });
  const { data: visitorSeries } = useQuery({
    queryKey: ["bi-visitors-series", rangeKey],
    queryFn: () => analyticsApi.getVisitorSeries(undefined, range.from, range.to),
  });
  const { data: loggedInVsGuest } = useQuery({
    queryKey: ["bi-visitors-logged-in", rangeKey],
    queryFn: () => analyticsApi.getLoggedInVsGuest(undefined, range.from, range.to),
  });
  const { data: activeVisitors } = useQuery({ queryKey: ["bi-visitors-active"], queryFn: analyticsApi.getActiveVisitors, refetchInterval: 30_000 });

  const { data: engagement } = useQuery({
    queryKey: ["bi-visitors-engagement", rangeKey],
    queryFn: () => analyticsApi.getEngagementSummary(undefined, range.from, range.to),
  });
  const { data: entryExit } = useQuery({
    queryKey: ["bi-visitors-entry-exit", rangeKey],
    queryFn: () => analyticsApi.getEntryExitPages(undefined, 8, range.from, range.to),
  });
  const { data: geo } = useQuery({
    queryKey: ["bi-visitors-geo", rangeKey],
    queryFn: () => analyticsApi.getGeoBreakdown(undefined, 8, range.from, range.to),
  });
  const { data: devices } = useQuery({
    queryKey: ["bi-visitors-devices", rangeKey],
    queryFn: () => analyticsApi.getDeviceBreakdown(undefined, range.from, range.to),
  });
  const { data: browsers } = useQuery({
    queryKey: ["bi-visitors-browsers", rangeKey],
    queryFn: () => analyticsApi.getBrowserBreakdown(undefined, range.from, range.to),
  });
  const { data: os } = useQuery({
    queryKey: ["bi-visitors-os", rangeKey],
    queryFn: () => analyticsApi.getOsBreakdown(undefined, range.from, range.to),
  });
  const { data: languages } = useQuery({
    queryKey: ["bi-visitors-languages", rangeKey],
    queryFn: () => analyticsApi.getLanguageBreakdown(undefined, 8, range.from, range.to),
  });
  const { data: trafficSources } = useQuery({
    queryKey: ["bi-visitors-traffic-sources", rangeKey],
    queryFn: () => analyticsApi.getTrafficSources(undefined, 8, range.from, range.to),
  });

  const { data: frequency } = useQuery({ queryKey: ["bi-visitors-frequency"], queryFn: analyticsApi.getReturningVisitorFrequency });
  const { data: recentSessions } = useQuery({ queryKey: ["bi-visitors-recent-sessions"], queryFn: () => analyticsApi.getRecentSessions(20) });

  const totalPageViews = visitorSeries?.series.reduce((sum, p) => sum + p.pageViews, 0) ?? 0;

  function toBarItems<T extends { sessions: number }>(rows: T[] | undefined, label: (r: T) => string): RankedBarListItem[] {
    return (rows ?? []).map((r, i) => ({ key: `${label(r)}-${i}`, label: label(r), value: r.sessions, valueLabel: r.sessions.toLocaleString(DISPLAY_LOCALE) }));
  }

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div>
        <h2 className="ui-heading"><UiText>Visitor analytics</UiText></h2>
        <p className="mt-1 text-sm text-fg-muted"><UiText>Who&apos;s coming to the site, where from, and what they do once they&apos;re here.</UiText></p>
      </div>

      {/* Visitors & sessions */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Visitors &amp; Sessions</UiText></h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {!overview || !funnel || !loggedInVsGuest ? (
            Array.from({ length: 10 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Total Visitors" value={overview.totalVisitors.toLocaleString(DISPLAY_LOCALE)} icon={<Users size={18} />} tone="accent" />
              <ConversionMetricCard
                label="Returning Visitors"
                value={overview.returningVisitors.toLocaleString(DISPLAY_LOCALE)}
                caption="lifetime"
                icon={<Repeat size={18} />}
                pct={overview.returningVisitorRatePct}
              />
              <StatTile label="Sessions" value={funnel.totalSessions.toLocaleString(DISPLAY_LOCALE)} icon={<Radio size={18} />} />
              <StatTile label="Pages Viewed" value={totalPageViews.toLocaleString(DISPLAY_LOCALE)} icon={<FileText size={18} />} />
              <StatTile label="Logged in" value={loggedInVsGuest.loggedIn.toLocaleString(DISPLAY_LOCALE)} icon={<LogIn size={18} />} />
              <StatTile label="Guest" value={loggedInVsGuest.guest.toLocaleString(DISPLAY_LOCALE)} icon={<Users size={18} />} />
              <StatTile label="Live Right Now" value={(activeVisitors?.count ?? 0).toLocaleString(DISPLAY_LOCALE)} icon={<Radio size={18} />} tone="warning" />
              <ConversionMetricCard label="Bounce Rate" value={`${funnel.bounceRate.toFixed(1)}%`} icon={<Globe2 size={18} />} pct={funnel.bounceRate} />
              <ConversionMetricCard
                label="Conversion Rate"
                value={`${funnel.conversionRate.toFixed(1)}%`}
                caption="orders ÷ sessions"
                icon={<ShoppingBag size={18} />}
                pct={funnel.conversionRate}
              />
            </>
          )}
        </div>
      </section>

      {/* Engagement */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Engagement</UiText></h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-5">
          {!engagement ? (
            Array.from({ length: 5 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Avg Session Duration" value={formatDuration(engagement.avgSessionDurationMs)} icon={<Radio size={18} />} />
              <StatTile label="Avg Time / Page" value={formatDuration(engagement.avgTimePerPageMs)} icon={<FileText size={18} />} />
              <StatTile label="Avg Pages / Session" value={engagement.avgPagesPerSession.toFixed(1)} icon={<FileText size={18} />} />
              <StatTile label="Avg Scroll Depth" value={`${engagement.avgScrollDepthPct.toFixed(0)}%`} icon={<Globe2 size={18} />} />
              <StatTile label="Avg Clicks / Page" value={engagement.avgClicksPerPage.toFixed(1)} icon={<Globe2 size={18} />} />
            </>
          )}
        </div>
      </section>

      {/* Entry & exit pages */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Landing pages</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={toBarItems(entryExit?.entryPages, (r) => r.path)} emptyLabel="No data yet for this range." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Exit pages</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={toBarItems(entryExit?.exitPages, (r) => r.path)} emptyLabel="No data yet for this range." />
          </CardContent>
        </Card>
      </section>

      {/* Geography */}
      <section>
        <h2 className="ui-group-label mb-2"><UiText>Geography</UiText></h2>
        <p className="mb-3 text-xs text-fg-subtle">
          <UiText>From an offline IP-to-location lookup — country is reliable, but region/city accuracy is rough, especially for mobile-carrier
          IPs, which often resolve to the same city regardless of the visitor&apos;s actual location.</UiText>
        </p>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 max-sm:gap-4">
          <Card>
            <CardHeader>
              <CardTitle><UiText>Countries</UiText></CardTitle>
            </CardHeader>
            <CardContent>
              <RankedBarList
                items={(geo?.countries ?? []).map((r, i) => ({
                  key: `${r.countryCode}-${i}`,
                  label: countryName(r.countryCode),
                  value: r.sessions,
                  valueLabel: r.sessions.toLocaleString(DISPLAY_LOCALE),
                }))}
                emptyLabel="No location data yet."
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle><UiText>Regions</UiText></CardTitle>
            </CardHeader>
            <CardContent>
              <RankedBarList items={toBarItems(geo?.regions, (r) => r.region)} emptyLabel="No location data yet." />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle><UiText>Cities</UiText></CardTitle>
            </CardHeader>
            <CardContent>
              <RankedBarList items={toBarItems(geo?.cities, (r) => r.city)} emptyLabel="No location data yet." />
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Device / browser / OS / language / referral */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Devices</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={(devices?.devices ?? []).map((r, i) => ({ key: `${r.device}-${i}`, label: t(r.device), value: r.sessions, valueLabel: r.sessions.toLocaleString(DISPLAY_LOCALE) }))}
              emptyLabel="No data yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Browsers</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={(browsers?.browsers ?? []).map((r, i) => ({ key: `${r.browser}-${i}`, label: r.browser, value: r.sessions, valueLabel: r.sessions.toLocaleString(DISPLAY_LOCALE) }))}
              emptyLabel="No data yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Operating system</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={toBarItems(os?.os, (r) => r.os)} emptyLabel="No data yet." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Language</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={toBarItems(languages?.languages, (r) => r.language)} emptyLabel="No data yet." />
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle><UiText>Referral sources</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList items={toBarItems(trafficSources?.sources, (r) => channelName(t, r.source))} emptyLabel="No data yet." />
          </CardContent>
        </Card>
      </section>

      {/* Returning visitor frequency */}
      <section>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Returning visitor frequency</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-xs text-fg-subtle">
              <UiText>Distinct days each known visitor has been active on, lifetime — how sticky the audience is, not just how many show up once.</UiText>
            </p>
            <RankedBarList
              items={(frequency?.buckets ?? []).map((b) => ({ key: b.bucket, label: t(b.bucket), value: b.visitors, valueLabel: b.visitors.toLocaleString(DISPLAY_LOCALE) }))}
              emptyLabel="No returning-visitor data yet."
            />
          </CardContent>
        </Card>
      </section>

      {/* Recent sessions — the visitor timeline */}
      <section>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Recent sessions</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!recentSessions || recentSessions.sessions.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No sessions recorded yet.</UiText></p>
            ) : (
              <Table className="min-w-[720px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Started</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Visitor</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Entry page</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Exit page</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Pages</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Duration</UiText></th>
                    <th className="pb-2"><UiText>Device</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {recentSessions.sessions.map((s) => (
                    <tr key={s.sessionId} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 text-fg-muted"><UiText>{timeAgo(s.startedAt)}</UiText></td>
                      <td className="py-2 pr-4 font-mono text-xs text-fg-muted">{s.visitorId ? s.visitorId.slice(0, 8) : "—"}</td>
                      <td className="max-w-[180px] truncate py-2 pr-4 text-fg">{s.entryPath}</td>
                      <td className="max-w-[180px] truncate py-2 pr-4 text-fg">{s.exitPath}</td>
                      <td className="py-2 pr-4 text-fg">{s.pageCount}</td>
                      <td className="py-2 pr-4 text-fg">{formatDuration(s.totalDurationMs)}</td>
                      <td className="py-2 text-fg"><UiText>{s.device}</UiText></td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Moved here from the dashboard's old "Marketing & Traffic" tab. */}
      <Card>
        <CardHeader>
          <CardTitle><UiText>When visitors show up (Bangladesh time, 30d)</UiText></CardTitle>
        </CardHeader>
        <CardContent>{heatmap && <TrafficHeatmap cells={heatmap.cells} />}</CardContent>
      </Card>

      <Card className="flex items-start gap-3 p-4 text-sm text-fg-muted">
        <Flame size={18} className="mt-0.5 shrink-0 text-fg-muted" />
        {clarityEnabled ? (
          <span><UiText>Click/scroll heatmaps and session recordings are active via Microsoft Clarity.</UiText></span>
        ) : (
          <span>
            <UiText>Click and scroll heatmaps are off. To turn them on, set <code className="rounded bg-surface-hover px-1 py-0.5 text-xs">CLARITY_ID</code>{" "}
            (a free{" "}
            <a href="https://clarity.microsoft.com" target="_blank" rel="noreferrer" className="underline">
              Microsoft Clarity
            </a>{" "}
            project id) in the website&apos;s setup.</UiText>
          </span>
        )}
      </Card>

      <Card className="flex items-start gap-3 border-info-100 bg-info-soft/60 p-4">
        <Info size={18} className="mt-0.5 shrink-0 text-info-fg" />
        <p className="text-sm text-info-fg">
          <UiText>Network/ISP isn&apos;t shown — the offline geo-IP lookup this store uses doesn&apos;t carry that data. The table above holds the latest
          visits; one visitor&apos;s whole history can&apos;t be searched yet.</UiText>
        </p>
      </Card>
    </div>
  );
}
