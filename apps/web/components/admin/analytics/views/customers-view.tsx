"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Wallet, Receipt, Info } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import { CohortRetentionGrid } from "@/components/admin/cohort-retention-grid";
import * as analyticsApi from "@/lib/api/admin-analytics";
import * as biApi from "@/lib/api/bi";
import { useCapability } from "@/hooks/use-capability";
import * as customersApi from "@/lib/api/admin-customers";
import { formatPrice, formatPriceWhole } from "@/lib/format";
import { useBiDateRange } from "@/components/admin/bi-date-range-context";
import { DISPLAY_LOCALE, type CustomerTag } from "@clothing-brand/shared";
import { paymentMethodLabel } from "@/components/admin/orders/order-filters";
import { TAG_META } from "@/lib/customer-tags";
import { UiText, useUiWords } from "@/components/ui/ui-text";


const DOW_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatHourLabel(hour: number): string {
  if (hour === 0) return "12a";
  if (hour === 12) return "12p";
  return hour < 12 ? `${hour}a` : `${hour - 12}p`;
}

function toBarItems<T>(rows: T[] | undefined, opts: { key: (r: T) => string; label: (r: T) => string; value: (r: T) => number; valueLabel: (r: T) => string }): RankedBarListItem[] {
  return (rows ?? []).map((r) => ({ key: opts.key(r), label: opts.label(r), value: opts.value(r), valueLabel: opts.valueLabel(r) }));
}

export default function CustomerIntelligencePage() {
  const t = useUiWords();
  // The Reports page's own date range (top right) drives this view too: it had its own 7D/30D/90D/All chips beside it, two
  // period controls on one screen (audit 2026-12-24). These endpoints take a rolling "last N days", like Overview's funnel.
  const { range } = useBiDateRange();
  const canSeeCustomers = useCapability("customers.view");
  const apiDays = Math.max(1, Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000) + 1);
  const legacyDays = apiDays;

  const { data: overview } = useQuery({ queryKey: ["bi-customers-overview"], queryFn: biApi.getExecutiveOverview });
  const { data: stats } = useQuery({ queryKey: ["bi-customers-stats"], queryFn: customersApi.getCustomerStats, enabled: canSeeCustomers });

  const { data: rfm } = useQuery({ queryKey: ["bi-customers-rfm"], queryFn: () => analyticsApi.getCustomerRfmTable(50) });
  const { data: frequency } = useQuery({ queryKey: ["bi-customers-frequency"], queryFn: analyticsApi.getPurchaseFrequencyDistribution });

  const { data: categories } = useQuery({ queryKey: ["bi-customers-categories", legacyDays], queryFn: () => analyticsApi.getTopCategories(legacyDays, 8) });
  const { data: sizeColor } = useQuery({ queryKey: ["bi-customers-size-color", apiDays], queryFn: () => analyticsApi.getSizeColorPerformance(apiDays) });
  const { data: paymentMethod } = useQuery({ queryKey: ["bi-customers-payment", apiDays], queryFn: () => analyticsApi.getFavoritePaymentMethod(apiDays) });

  const { data: location } = useQuery({ queryKey: ["bi-customers-location", apiDays], queryFn: () => analyticsApi.getCustomerLocationBreakdown(apiDays, 8) });

  const { data: timing } = useQuery({ queryKey: ["bi-customers-timing", apiDays], queryFn: () => analyticsApi.getPurchaseTimeDistribution(apiDays) });

  const { data: cohorts } = useQuery({ queryKey: ["bi-customers-cohorts"], queryFn: analyticsApi.getCohortRetention });

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div>
        <h2 className="ui-heading"><UiText>Customer insights</UiText></h2>
        <p className="mt-1 text-sm text-fg-muted"><UiText>Who buys, how often, what they prefer, and who needs attention.</UiText></p>
      </div>

      {/* Value */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Value</UiText></h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          {!overview ? (
            Array.from({ length: 2 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Customer lifetime value" value={formatPriceWhole(overview.customerLifetimeValue)} icon={<Wallet size={18} />} tone="accent" />
              <StatTile label="Average order value" value={formatPriceWhole(overview.aovLifetime)} icon={<Receipt size={18} />} />
            </>
          )}
        </div>
      </section>

      {/* Segments — reused directly from the customers list's own stats endpoint, so counts here
          always match filtering the customers list by the same tag. */}
      {canSeeCustomers && <section>
        <h2 className="ui-group-label mb-3"><UiText>Segments (lifetime)</UiText></h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
          {!stats ? (
            Array.from({ length: 10 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Total Customers" value={stats.totalCustomers.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} />
              <StatTile label="VIP" value={stats.vipCustomers.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} tone="accent" />
              <StatTile label="Returning" value={stats.repeatCustomers.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} />
              <StatTile label="One-Time Buyers" value={stats.oneTimeBuyers.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} />
              <StatTile label="New This Month" value={stats.newThisMonth.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} />
              <StatTile label="Inactive (90d)" value={stats.inactive90.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} tone={stats.inactive90 > 0 ? "warning" : "default"} />
              <StatTile label="High-Risk (Suspicious)" value={stats.suspiciousCount.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} tone={stats.suspiciousCount > 0 ? "warning" : "default"} />
              <StatTile label="COD risk" value={stats.codRiskCount.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} tone={stats.codRiskCount > 0 ? "warning" : "default"} />
              <StatTile label="Blocked" value={stats.blockedCount.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} />
              <StatTile label="Lifetime realised net sales" value={formatPriceWhole(stats.lifetimeRevenue)} icon={<Wallet size={18} />} tone="accent" />
            </>
          )}
        </div>
      </section>}

      {/* RFM & frequency */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle><UiText>RFM — top customers by lifetime value</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!rfm || rfm.customers.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No customers with orders yet.</UiText></p>
            ) : (
              <Table className="min-w-[560px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Customer</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Recency</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Frequency</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Monetary</UiText></th>
                    <th className="pb-2"><UiText>Tags</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {rfm.customers.map((c) => (
                    <tr key={c.id} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-medium text-fg">
                        <Link href={`/admin/customers/${c.id}`} className="hover:text-fg-muted">
                          {c.name}
                        </Link>
                      </td>
                      <td className="py-2 pr-4 text-fg-muted"><UiText>{c.recencyDays === null ? "—" : `${c.recencyDays}d ago`}</UiText></td>
                      <td className="py-2 pr-4 text-fg-muted">{c.frequency}</td>
                      <td className="py-2 pr-4 text-fg">{formatPrice(c.monetary)}</td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-1">
                          {c.tags.map((tag) => (
                            <span key={tag} className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-fg-muted">
                              <UiText>{TAG_META[tag as CustomerTag]?.label ?? tag}</UiText>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Purchase frequency (lifetime)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(frequency?.buckets, {
                key: (b) => b.bucket,
                label: (b) => t(b.bucket),
                value: (b) => b.customers,
                valueLabel: (b) => b.customers.toLocaleString(DISPLAY_LOCALE),
              })}
              emptyLabel="No purchase history yet."
            />
          </CardContent>
        </Card>
      </section>

      {/* Preferences */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Preferred category</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(categories?.categories, {
                key: (c) => c.name,
                label: (c) => c.name,
                value: (c) => c.revenue,
                valueLabel: (c) => formatPrice(c.revenue),
              })}
              emptyLabel="No sales recorded yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Favorite payment method</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(paymentMethod?.methods, {
                key: (m) => m.method,
                label: (m) => t(paymentMethodLabel(m.method)),
                value: (m) => m.orders,
                valueLabel: (m) => `${m.orders} · ${formatPrice(m.revenue)}`,
              })}
              emptyLabel="No orders recorded yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Favorite size</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(sizeColor?.sizes, {
                key: (s) => s.value,
                label: (s) => s.value,
                value: (s) => s.unitsSold,
                valueLabel: (s) => s.unitsSold.toLocaleString(DISPLAY_LOCALE),
              })}
              emptyLabel="No sales recorded yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Favorite color</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(sizeColor?.colors, {
                key: (c) => c.value,
                label: (c) => c.value,
                value: (c) => c.unitsSold,
                valueLabel: (c) => c.unitsSold.toLocaleString(DISPLAY_LOCALE),
              })}
              emptyLabel="No sales recorded yet."
            />
          </CardContent>
        </Card>
      </section>

      {/* Location */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>By division</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(location?.divisions, {
                key: (d) => d.division,
                label: (d) => d.division,
                value: (d) => d.orders,
                valueLabel: (d) => `${d.orders} · ${formatPrice(d.revenue)}`,
              })}
              emptyLabel="No orders recorded yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>By district</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(location?.districts, {
                key: (d) => d.district,
                label: (d) => d.district,
                value: (d) => d.orders,
                valueLabel: (d) => `${d.orders} · ${formatPrice(d.revenue)}`,
              })}
              emptyLabel="No orders recorded yet."
            />
          </CardContent>
        </Card>
      </section>

      {/* Timing */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Most purchased hour</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(timing?.byHour, {
                key: (h) => String(h.hour),
                label: (h) => formatHourLabel(h.hour),
                value: (h) => h.orders,
                valueLabel: (h) => h.orders.toLocaleString(DISPLAY_LOCALE),
              })}
              emptyLabel="No orders recorded yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Most purchased day</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(timing?.byDayOfWeek, {
                key: (d) => String(d.dow),
                label: (d) => t(DOW_LABELS[d.dow] ?? String(d.dow)),
                value: (d) => d.orders,
                valueLabel: (d) => d.orders.toLocaleString(DISPLAY_LOCALE),
              })}
              emptyLabel="No orders recorded yet."
            />
          </CardContent>
        </Card>
      </section>

      {/* Lifetime history — reused directly from the existing cohort retention grid. */}
      <section>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Lifetime history — cohort retention</UiText></CardTitle>
          </CardHeader>
          <CardContent>{cohorts && <CohortRetentionGrid cohorts={cohorts.cohorts} />}</CardContent>
        </Card>
      </section>

      <Card className="flex items-start gap-3 border-info-100 bg-info-soft/60 p-4">
        <Info size={18} className="mt-0.5 shrink-0 text-info-fg" />
        <p className="text-sm text-info-fg">
          <UiText>Age and gender aren&apos;t shown — nothing collects them today, and adding that would need new profile fields plus a UX to
          collect them, not just a report. Favorite courier isn&apos;t shown either — Steadfast is this store&apos;s only integrated
          courier, so that breakdown would just be a constant, not a real signal. A single customer&apos;s own order history and
          timeline already live on their profile page under Customers.</UiText>
        </p>
      </Card>
    </div>
  );
}
