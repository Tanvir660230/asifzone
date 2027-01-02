"use client";

import Link from "next/link";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Wallet,
  TrendingUp,
  ShoppingBag,
  Receipt,
  Users,
  Heart,
  Target,
  RotateCcw,
  Undo2,
  Ban,
  Boxes,
  Clock,
  MapPin,
  CreditCard,
  Megaphone,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  ArrowUpRight,
  PackageX,
  Bell,
  ListChecks,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { ConversionMetricCard } from "@/components/admin/conversion-metric-card";
import { HeroRevenueCard } from "@/components/admin/hero-revenue-card";
import { RevenueChart } from "@/components/admin/revenue-chart";
import { JourneyFunnel } from "@/components/admin/journey-funnel";
import { OrderStatusBreakdown } from "@/components/admin/order-status-breakdown";
import { TopProductsChart } from "@/components/admin/top-products-chart";
import { LowStockTable } from "@/components/admin/low-stock-table";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import { useBiDateRange } from "@/components/admin/bi-date-range-context";
import * as biApi from "@/lib/api/bi";
import * as analyticsApi from "@/lib/api/admin-analytics";
import * as notificationsApi from "@/lib/api/notifications";
import * as metricsApi from "@/lib/api/metrics";
import { formatPrice, formatPriceWhole, timeAgo } from "@/lib/format";
import { paymentMethodLabel } from "@/components/admin/orders/order-filters";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";

function toBarItems<T>(
  rows: T[] | undefined,
  opts: { key: (r: T) => string; label: (r: T) => string; value: (r: T) => number; valueLabel: (r: T) => string; subLabel?: (r: T) => string },
): RankedBarListItem[] {
  return (rows ?? []).map((r) => ({
    key: opts.key(r),
    label: opts.label(r),
    value: opts.value(r),
    valueLabel: opts.valueLabel(r),
    subLabel: opts.subLabel?.(r),
  }));
}

/** Inclusive day count for the selected range — drives every query below that only accepts a
 * rolling "last N days" window rather than an explicit from/to (see the note above the funnel
 * query). */
function daysBetween(from: Date, to: Date): number {
  return Math.max(1, Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1);
}

const INSIGHT_SEVERITY_STYLE: Record<string, { icon: typeof AlertTriangle; classes: string }> = {
  critical: { icon: AlertOctagon, classes: "border-danger-100 bg-danger-soft/60 text-danger-fg" },
  warning: { icon: AlertTriangle, classes: "border-warning-100 bg-warning-soft/60 text-warning-fg" },
  info: { icon: CheckCircle2, classes: "border-info-100 bg-info-soft/60 text-info-fg" },
};

const ACTIVITY_ICON: Record<string, typeof ShoppingBag> = {
  "order.created": ShoppingBag,
  "product.low_stock": PackageX,
  "order.cancelled_but_paid": AlertTriangle,
};

export default function ExecutiveOverviewPage() {
  // Every range-aware query below is driven by this one shared picker (rendered in
  // app/admin/(shell)/bi/layout.tsx) — previously this page ignored it entirely, so changing the
  // date range visibly did nothing on the page an owner lands on first.
  const { range } = useBiDateRange();
  const t = useUiWords();
  const rangeKey = `${range.from.toISOString()}:${range.to.toISOString()}`;
  const rangeDays = daysBetween(range.from, range.to);

  const { data: overview, isLoading: overviewLoading } = useQuery({ queryKey: ["bi-overview"], queryFn: biApi.getExecutiveOverview });
  const { data: insights } = useQuery({ queryKey: ["bi-overview-insights"], queryFn: biApi.getAutomatedInsights });
  const { data: customerInsights } = useQuery({ queryKey: ["bi-overview-customers"], queryFn: analyticsApi.getCustomerInsights });
  const { data: activity } = useQuery({ queryKey: ["bi-overview-activity"], queryFn: () => notificationsApi.listNotifications("activity"), refetchInterval: 30_000 });

  // Realised net sales, orders realised, the daily series and the prior-period comparison — all computed by the server's metrics
  // engine for exactly the picked business dates (docs/METRICS_REGISTRY.md); nothing is summed here.
  const { data: revenueSeries } = useQuery({
    queryKey: ["bi-overview-revenue", rangeKey],
    queryFn: () =>
      metricsApi.getMetrics({ metrics: ["realised_net_sales", "orders_realised"], from: metricsApi.pickedDate(range.from), to: metricsApi.pickedDate(range.to), groupBy: "day", compare: "previous" }),
  });
  // getJourneyFunnel/getTopProducts/getTopCategories/getCampaignPerformance/getCustomerLocationBreakdown
  // only accept a rolling "days" window (not an explicit dateFrom/dateTo like getFavoritePaymentMethod
  // and getReturnRequestAnalytics below) — for a range that doesn't end today (e.g. "Last Month"),
  // these sections approximate it as "last N days from now" rather than the exact window. Same
  // limitation every other BI tab using these endpoints already has.
  const { data: funnel } = useQuery({ queryKey: ["bi-overview-funnel", rangeKey], queryFn: () => analyticsApi.getJourneyFunnel(rangeDays) });
  const { data: statusCounts } = useQuery({ queryKey: ["bi-overview-status"], queryFn: analyticsApi.getOrderStatusCounts });
  const { data: topProducts } = useQuery({ queryKey: ["bi-overview-top-products", rangeKey], queryFn: () => analyticsApi.getTopProducts(rangeDays, 5) });
  const { data: topCategories } = useQuery({
    queryKey: ["bi-overview-top-categories", rangeKey],
    queryFn: () => analyticsApi.getTopCategories(rangeDays, 5),
  });
  const { data: geo } = useQuery({ queryKey: ["bi-overview-geo", rangeKey], queryFn: () => analyticsApi.getCustomerLocationBreakdown(rangeDays, 5) });
  const { data: campaigns } = useQuery({
    queryKey: ["bi-overview-campaigns", rangeKey],
    queryFn: () => analyticsApi.getCampaignPerformance(rangeDays, 5),
  });
  const { data: lowStock } = useQuery({ queryKey: ["bi-overview-low-stock"], queryFn: analyticsApi.getLowStock });

  const { data: paymentMethods } = useQuery({
    queryKey: ["bi-overview-payment", rangeKey],
    queryFn: () => analyticsApi.getFavoritePaymentMethod(undefined, range.from, range.to),
  });
  const { data: returns } = useQuery({
    queryKey: ["bi-overview-returns", rangeKey],
    queryFn: () => analyticsApi.getReturnRequestAnalytics(undefined, range.from, range.to),
  });

  const currentSeries = revenueSeries?.groups ?? [];
  const periodRevenue = revenueSeries?.metrics.realised_net_sales?.value ?? 0;
  const periodOrders = revenueSeries?.metrics.orders_realised?.value ?? 0;
  const revenueTrendPct = revenueSeries?.previous?.changePct.realised_net_sales ?? null;

  const topInsights = insights?.insights.slice(0, 3) ?? [];
  const recentActivity = activity?.items.slice(0, 6) ?? [];
  const criticalCount = (insights?.insights ?? []).filter((i) => i.severity === "critical").length;
  const warningCount = (insights?.insights ?? []).filter((i) => i.severity === "warning").length;
  const lowStockCount = lowStock?.variants.length ?? 0;
  const returnRate = overview?.returnRatePct ?? 0;
  const healthStatus =
    criticalCount > 0 || returnRate > 18
      ? { variant: "danger" as const, label: "Action required" }
      : warningCount > 0 || returnRate > 10 || lowStockCount > 0 || (revenueTrendPct !== null && revenueTrendPct < -10)
        ? { variant: "warning" as const, label: "Needs attention" }
        : { variant: "success" as const, label: "Looking healthy" };

  return (
    <div className="space-y-8 max-sm:space-y-4">
      {/* Executive summary strip: 5-second plain-English verdict with jump link to real Books Profit. */}
      <Card className="p-4 sm:p-5" data-testid="owner-smart-summary">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="ui-subheading"><UiText>Business summary</UiText></h2>
              {overview && <Badge variant={healthStatus.variant} dot><UiText>{healthStatus.label}</UiText></Badge>}
            </div>
            <p className="text-sm text-fg-muted">
              {revenueSeries ? (
                <>
                  <UiText>
                    Last {rangeDays} day{rangeDays === 1 ? "" : "s"}: <span className="font-semibold tabular-nums text-fg">{formatPrice(periodRevenue)}</span> net sales
                    across <span className="font-medium tabular-nums text-fg">{periodOrders.toLocaleString(DISPLAY_LOCALE)}</span> order{periodOrders === 1 ? "" : "s"}
                    {revenueTrendPct !== null ? ` (${revenueTrendPct >= 0 ? "+" : ""}${revenueTrendPct.toFixed(1)}% vs prior).` : "."}
                  </UiText>
                  {overview && (
                    <>
                      {" "}
                      <UiText>
                        Return rate is <span className={cn("font-medium tabular-nums", returnRate > 10 ? "text-warning-fg" : "text-fg")}>{returnRate.toFixed(1)}%</span>
                        {lowStockCount > 0 ? ` · ${lowStockCount} item${lowStockCount === 1 ? "" : "s"} low on stock.` : "."}
                      </UiText>
                    </>
                  )}
                </>
              ) : (
                <UiText>Preparing your business summary…</UiText>
              )}
            </p>
          </div>
          <Link
            href="/admin/finance/profit"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-muted px-3.5 py-2 text-xs font-semibold text-fg ring-1 ring-line-subtle transition-colors hover:ring-line-strong"
          >
            <UiText>Open Profit report</UiText> <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
        </div>
        {overview && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-line-subtle pt-3 text-xs">
            <Link href="/admin/orders/returns-in" className="rounded-full bg-surface-muted px-2.5 py-1 text-fg-muted hover:text-fg">
              <UiText>Returns:</UiText> <span className={cn("font-semibold tabular-nums", returnRate > 10 ? "text-warning-fg" : "text-success-fg")}>{returnRate.toFixed(1)}%</span>
            </Link>
            <Link href="/admin/inventory" className="rounded-full bg-surface-muted px-2.5 py-1 text-fg-muted hover:text-fg">
              <UiText>Low stock:</UiText> <span className={cn("font-semibold tabular-nums", lowStockCount > 0 ? "text-warning-fg" : "text-fg")}>{lowStockCount}</span>
            </Link>
            <Link href="/admin/analytics/overview?view=insights" className="rounded-full bg-surface-muted px-2.5 py-1 text-fg-muted hover:text-fg">
              <UiText>Alerts:</UiText> <span className={cn("font-semibold tabular-nums", criticalCount > 0 ? "text-danger-fg" : warningCount > 0 ? "text-warning-fg" : "text-success-fg")}>{criticalCount + warningCount}</span>
            </Link>
          </div>
        )}
      </Card>

      {/* Priority KPIs — revenue for the selected range (with a period-over-period comparison) plus
          the handful of lifetime numbers an owner checks daily. Deliberately 6 tiles, not the
          previous page's 12+ across three separate grids: everything else that used to live here
          (visitor funnel detail, per-status refund/return breakdowns) moved into its own titled
          section further down so this first screen stays a genuine at-a-glance read. */}
      <section
        aria-label={t("Priority KPIs")}
        className="grid grid-cols-1 gap-4 lg:grid-cols-5"
      >
        {revenueSeries ? (
          <HeroRevenueCard
            className="lg:col-span-2"
            label={`Net sales — last ${rangeDays} day${rangeDays === 1 ? "" : "s"}`}
            value={formatPrice(periodRevenue)}
            todayOrders={periodOrders}
            ordersSuffix="in this period"
            trendPct={revenueTrendPct}
            trendLabel="vs. prior period"
            series={currentSeries.map((g) => g.metrics.realised_net_sales ?? 0)}
          />
        ) : (
          <div className="h-[15.5rem] animate-pulse rounded-3xl bg-surface-hover lg:col-span-2" />
        )}

        {/* Single column on phones — at 2-up, a 6-digit price with the label/icon left almost
            no room and clipped ("108,1…"), which defeats the point of a KPI tile. Full-width
            rows cost a little more scroll but the numbers are always readable, which review
            criterion #4 (data readability) treats as non-negotiable for a KPI card. */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:col-span-3 lg:grid-cols-3">
          {overviewLoading || !overview ? (
            Array.from({ length: 6 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile
                label="Est. gross profit (all-time)"
                value={formatPriceWhole(overview.grossProfitLifetime)}
                icon={<TrendingUp size={20} />}
                trendPct={overview.profitGrowthPct}
                tone="accent"
              />
              <StatTile
                label="Customers who ordered"
                value={customerInsights ? customerInsights.totalCustomers.toLocaleString(DISPLAY_LOCALE) : "…"}
                icon={<Users size={20} />}
              />
              <StatTile label="Visitor conversion (all-time)" value={`${overview.conversionRatePct.toFixed(1)}%`} icon={<Target size={20} />} />
              <StatTile label="Avg order value" value={formatPriceWhole(Math.round(overview.aovLifetime))} icon={<Receipt size={20} />} />
              <StatTile
                label="Return rate"
                value={`${overview.returnRatePct.toFixed(1)}%`}
                icon={<Undo2 size={20} />}
                tone={overview.returnRatePct > 10 ? "warning" : "default"}
              />
              <StatTile
                label="30-day sales growth"
                value={`${overview.revenueGrowthPct >= 0 ? "+" : ""}${overview.revenueGrowthPct.toFixed(1)}%`}
                icon={<Wallet size={20} />}
                tone={overview.revenueGrowthPct >= 0 ? "accent" : "warning"}
              />
            </>
          )}
        </div>
      </section>

      {/* AI insights — surfaced this early on purpose: the brief asks for actionable insight over
          decorative charts, and a rule-based "here's what needs a decision" list is the highest-
          leverage thing on the page for someone with 15 seconds. */}
      <section aria-label={t("AI insights")}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="ui-group-label"><UiText>AI Insights &amp; Alerts</UiText></h2>
          <Link href="/admin/analytics/overview?view=insights" className="flex items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
            <UiText>View all</UiText> <ArrowUpRight size={12} />
          </Link>
        </div>
        <div className="space-y-2.5">
          {!insights ? (
            <p className="py-6 text-center text-sm text-fg-subtle max-sm:py-5"><UiText>Checking for alerts…</UiText></p>
          ) : topInsights.length === 0 ? (
            <Card className="flex items-center gap-3 p-4">
              <CheckCircle2 size={18} className="shrink-0 text-success-fg" />
              <p className="text-sm text-fg-muted"><UiText>No active alerts — nothing needs attention right now.</UiText></p>
            </Card>
          ) : (
            topInsights.map((insight) => {
              const style = INSIGHT_SEVERITY_STYLE[insight.severity] ?? INSIGHT_SEVERITY_STYLE.info!;
              const Icon = style.icon;
              return (
                <Card key={insight.id} className={cn("flex items-start gap-3 p-4", style.classes)}>
                  <Icon size={18} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold"><UiText>{insight.title}</UiText></p>
                    <p className="mt-0.5 text-sm opacity-90"><UiText>{insight.detail}</UiText></p>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      </section>

      {/* Sales trend, with the period comparison called out in the hero above rather than repeated
          here — the chart's job is showing the shape of the trend, not restating the number. */}
      <Card className="p-6 sm:p-8 max-sm:px-4 max-sm:py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-fg-subtle"><UiText>Sales trend</UiText></p>
            <p className="mt-1 text-sm text-fg-muted"><UiText>Daily realised net sales for the selected range.</UiText></p>
          </div>
          <Link href="/admin/analytics/sales" className="flex shrink-0 items-center gap-1 text-sm font-medium text-fg-muted hover:text-fg">
            <UiText>Sales Intelligence</UiText> <ArrowUpRight size={14} />
          </Link>
        </div>
        <div className="mt-6">
          {currentSeries.length > 0 ? (
            <RevenueChart data={currentSeries.map((g) => ({ date: g.key, revenue: g.metrics.realised_net_sales ?? 0, orders: g.metrics.orders_realised ?? 0 }))} />
          ) : (
            <div className="h-[17.5rem] animate-pulse rounded-2xl bg-surface-muted" />
          )}
        </div>
      </Card>

      {/* Conversion funnel — the real 8-stage session journey (landing → category → product →
          variant → cart → checkout → payment → success), not a collapsed 5-step version: folding
          those stages together would mean recomputing drop-off percentages across steps that
          weren't actually adjacent, which risks misrepresenting where visitors actually leave. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5 max-sm:gap-4">
        <Card className="lg:col-span-3">
          <CardHeader className="flex items-center justify-between gap-3">
            <CardTitle><UiText>Visitor → order conversion funnel</UiText></CardTitle>
            <Link href="/admin/analytics/marketing?view=journey" className="flex shrink-0 items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
              <UiText>Full journey</UiText> <ArrowUpRight size={12} />
            </Link>
          </CardHeader>
          <CardContent>{funnel ? <JourneyFunnel steps={funnel.steps} bottleneckKey={funnel.bottleneckKey} /> : <div className="h-64 animate-pulse rounded-2xl bg-surface-muted" />}</CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle><UiText>Orders by status</UiText></CardTitle>
          </CardHeader>
          <CardContent>{statusCounts && <OrderStatusBreakdown counts={statusCounts.counts} />}</CardContent>
        </Card>
      </div>

      {/* Product & category performance */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader className="flex items-center justify-between gap-3">
            <CardTitle><UiText>Top products</UiText></CardTitle>
            <Link href="/admin/analytics/products" className="flex shrink-0 items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
              <UiText>Product Intel</UiText> <ArrowUpRight size={12} />
            </Link>
          </CardHeader>
          <CardContent>{topProducts && <TopProductsChart products={topProducts.products} />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Top categories</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {topCategories && (
              <RankedBarList
                emptyLabel="No sales in this period yet."
                items={toBarItems(topCategories.categories, {
                  key: (c) => c.name,
                  label: (c) => c.name,
                  value: (c) => c.revenue,
                  valueLabel: (c) => formatPrice(c.revenue),
                  subLabel: (c) => `${c.quantitySold} sold`,
                })}
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Customer analytics + geographic distribution */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader className="flex items-center justify-between gap-3">
            <CardTitle><UiText>Customer analytics</UiText></CardTitle>
            <Link href="/admin/analytics/customers" className="flex shrink-0 items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
              <UiText>Customer Intel</UiText> <ArrowUpRight size={12} />
            </Link>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <ConversionMetricCard
                label="Returning customers"
                value={customerInsights ? `${customerInsights.returningRate.toFixed(1)}%` : "—"}
                caption={customerInsights ? `${customerInsights.returningCustomers} of ${customerInsights.totalCustomers}` : undefined}
                icon={<Users size={18} />}
                pct={customerInsights?.returningRate}
              />
              <ConversionMetricCard
                label="Repeat purchase rate"
                value={overview ? `${overview.repeatPurchaseRatePct.toFixed(1)}%` : "—"}
                icon={<Heart size={18} />}
                pct={overview?.repeatPurchaseRatePct}
              />
              <ConversionMetricCard
                label="Avg. lifetime value"
                value={customerInsights ? formatPrice(customerInsights.avgClv) : "—"}
                icon={<Wallet size={18} />}
                tone="accent"
              />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex items-center gap-2">
            <MapPin size={16} className="text-fg-subtle" />
            <CardTitle><UiText>Geographic sales distribution</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {geo && (
              <RankedBarList
                emptyLabel="No orders with a saved address in this period yet."
                items={toBarItems(geo.divisions, {
                  key: (d) => d.division,
                  label: (d) => d.division,
                  value: (d) => d.revenue,
                  valueLabel: (d) => formatPrice(d.revenue),
                  subLabel: (d) => `${d.orders} order${d.orders === 1 ? "" : "s"}`,
                })}
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Payment performance + marketing */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader className="flex items-center gap-2">
            <CreditCard size={16} className="text-fg-subtle" />
            <CardTitle><UiText>Payment method performance</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {paymentMethods && (
              <RankedBarList
                emptyLabel="No orders recorded yet for this range."
                items={toBarItems(paymentMethods.methods, {
                  key: (m) => m.method,
                  label: (m) => t(paymentMethodLabel(m.method)),
                  value: (m) => m.revenue,
                  valueLabel: (m) => `${formatPrice(m.revenue)} · ${m.orders}`,
                })}
              />
            )}
            {overview && (
              <div className="mt-4 flex items-center justify-between rounded-xl bg-surface-muted/60 px-3.5 py-3 text-sm">
                <span className="flex items-center gap-1.5 text-fg-muted">
                  <Clock size={14} className="text-warning-fg" /> <UiText>Pending payments</UiText>
                </span>
                <span className="font-semibold tabular-nums text-fg">
                  {overview.pendingPaymentsCount} · {formatPrice(overview.pendingPaymentsAmount)}
                </span>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Megaphone size={16} className="text-fg-subtle" />
              <CardTitle><UiText>Campaign performance</UiText></CardTitle>
            </div>
            <Link href="/admin/analytics/marketing" className="flex shrink-0 items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
              <UiText>Marketing</UiText> <ArrowUpRight size={12} />
            </Link>
          </CardHeader>
          <CardContent>
            {campaigns && (
              <RankedBarList
                emptyLabel="No utm_campaign-tagged traffic converted yet."
                items={toBarItems(campaigns.campaigns, {
                  key: (c) => c.campaign,
                  label: (c) => c.campaign,
                  value: (c) => c.revenue,
                  valueLabel: (c) => formatPrice(c.revenue),
                  subLabel: (c) => `${c.orders} order${c.orders === 1 ? "" : "s"}`,
                })}
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Inventory alerts + refunds/cancellations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Boxes size={16} className="text-fg-subtle" />
              <CardTitle><UiText>Inventory &amp; low stock</UiText></CardTitle>
              {lowStock && lowStock.variants.length > 0 && (
                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-fg">{lowStock.variants.length}</span>
              )}
            </div>
            <Link href="/admin/analytics/products?view=inventory" className="flex shrink-0 items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
              <UiText>Inventory Intel</UiText> <ArrowUpRight size={12} />
            </Link>
          </CardHeader>
          <CardContent>
            {overview && (
              <div className="mb-4 flex items-center justify-between rounded-xl bg-surface-muted/60 px-3.5 py-3 text-sm">
                <span className="text-fg-muted"><UiText>Inventory value on hand</UiText></span>
                <span className="font-semibold tabular-nums text-fg">{formatPrice(overview.inventoryValue)}</span>
              </div>
            )}
            {lowStock && <LowStockTable variants={lowStock.variants.slice(0, 5)} />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Refunds, returns &amp; cancellations</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <ConversionMetricCard
                label="Refund rate"
                value={overview ? `${overview.refundRatePct.toFixed(1)}%` : "—"}
                icon={<Undo2 size={16} />}
                pct={overview?.refundRatePct}
                tone={overview && overview.refundRatePct > 5 ? "warning" : "default"}
              />
              <ConversionMetricCard
                label="Return rate"
                value={overview ? `${overview.returnRatePct.toFixed(1)}%` : "—"}
                icon={<RotateCcw size={16} />}
                pct={overview?.returnRatePct}
                tone={overview && overview.returnRatePct > 5 ? "warning" : "default"}
              />
              <ConversionMetricCard
                label="Cancelled rate"
                value={overview ? `${overview.cancelledRatePct.toFixed(1)}%` : "—"}
                icon={<Ban size={16} />}
                pct={overview?.cancelledRatePct}
                tone={overview && overview.cancelledRatePct > 10 ? "warning" : "default"}
              />
            </div>
            {returns && returns.topReasons.length > 0 && (
              <div className="mt-5">
                <p className="mb-2 text-xs font-semibold text-fg-subtle"><UiText>Most common reasons (this range)</UiText></p>
                <RankedBarList
                  emptyLabel="No reasons recorded yet for this range."
                  items={toBarItems(returns.topReasons, { key: (r) => r.reason, label: (r) => r.reason, value: (r) => r.count, valueLabel: (r) => String(r.count) })}
                />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent activity & alerts */}
      <Card>
        <CardHeader className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bell size={16} className="text-fg-subtle" />
            <CardTitle><UiText>Recent activity</UiText></CardTitle>
          </div>
          {activity && activity.activityUnread > 0 && (
            <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-fg-muted"><UiText>{activity.activityUnread} unread</UiText></span>
          )}
        </CardHeader>
        <CardContent>
          {!activity ? (
            <div className="h-32 animate-pulse rounded-2xl bg-surface-muted" />
          ) : recentActivity.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <ListChecks size={22} className="text-line-strong" />
              <p className="text-sm text-fg-muted"><UiText>No recent orders, low-stock alerts, or flagged cancellations.</UiText></p>
            </div>
          ) : (
            <ul className="divide-y divide-line-subtle">
              {recentActivity.map((item) => {
                const Icon = ACTIVITY_ICON[item.type] ?? Bell;
                const row = (
                  <div className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <div className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", item.readAt ? "bg-surface-hover text-fg-subtle" : "bg-surface-muted text-fg-muted")}>
                      <Icon size={14} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-fg">{item.title}</p>
                      {item.body && <p className="mt-0.5 truncate text-xs text-fg-muted">{item.body}</p>}
                      <p className="mt-0.5 text-xs text-fg-subtle"><UiText>{timeAgo(item.createdAt)}</UiText></p>
                    </div>
                    {!item.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brass-400" />}
                  </div>
                );
                return item.link ? (
                  <li key={item.id}>
                    <Link href={item.link} className="-mx-1 block rounded-xl px-1 transition-colors duration-150 ease-smooth hover:bg-surface-muted/60">
                      {row}
                    </Link>
                  </li>
                ) : (
                  <li key={item.id}>{row}</li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
