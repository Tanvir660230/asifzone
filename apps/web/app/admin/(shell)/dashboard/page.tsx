"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CheckSquare, PhoneMissed, Plus, ScanLine, Tag, UserRoundX, PackageOpen } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { PermissionGate } from "@/components/admin/permission-gate";
import { MetricCard, MetricCardSkeleton, MetricStrip } from "@/components/admin/metric-card";
import { RevenueChartCard, type RevenueRangeDays } from "@/components/admin/revenue-chart-card";
import { ProfitGlance } from "@/components/admin/dashboard/profit-glance";
import { MonthTargets } from "@/components/admin/targets/month-targets";
import { LowStockTable } from "@/components/admin/low-stock-table";
import { DemandForecastTable } from "@/components/admin/demand-forecast-table";
import { HOME_CARD_IDS, type HomeCardId } from "@clothing-brand/shared";
import { ArrangeHomeButton, useHomeLayout } from "@/components/admin/dashboard/arrange-home";
import { ActionCenter } from "@/components/admin/dashboard/action-center";
import { RecentOrdersCard } from "@/components/admin/dashboard/recent-orders-card";
import { StockLine } from "@/components/admin/dashboard/stock-line";
import { CourierHealthCard, PaymentsHealthCard } from "@/components/admin/dashboard/health-cards";
import { InsightsStrip } from "@/components/admin/dashboard/insights-strip";
import { AbandonedCartsDrawer } from "@/components/admin/dashboard/abandoned-carts-drawer";
import { HOME_FOCUS_STAGES, useHomeFocus, type HomeFocus } from "@/components/admin/dashboard/home-focus";
import { WorkLine, useWorkLineCounts } from "@/components/admin/orders/work-line";
import { SegmentedControl } from "@/components/ui/tabs";
import { useCurrentAdmin } from "@/hooks/use-current-admin";
import { useAttentionCounts } from "@/hooks/use-attention-counts";
import { useCapabilities } from "@/hooks/use-capability";
import * as analyticsApi from "@/lib/api/admin-analytics";
import * as booksApi from "@/lib/api/finance-books";
import { addDays } from "@/lib/profit-period";
import { computeTrendPct, formatPrice, formatPriceWhole, formatStoreDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/** An Apple-style section title: sentence case, semibold, with an optional quiet link on the right. */
function SectionHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="ui-heading"><UiText>{title}</UiText></h2>
      {action}
    </div>
  );
}

function SectionLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="ui-hit flex shrink-0 items-center gap-0.5 text-sm font-medium text-accent hover:underline">
      {children} <ArrowUpRight size={13} aria-hidden />
    </Link>
  );
}

const LOW_STOCK_SHOWN = 6;

/** A few big shortcuts under a focus's work line — where that person's other daily jobs start. */
function ShortcutRow({ items }: { items: Array<{ href: string; icon: typeof Plus; label: string; count?: number }> }) {
  return (
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className="ui-hit flex min-h-12 items-center gap-3 rounded-xl bg-surface px-4 py-3 text-sm font-medium text-fg shadow ring-1 ring-line transition-colors hover:bg-accent/[0.03]"
        >
          <item.icon size={17} className="shrink-0 text-fg-muted" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate"><UiText>{item.label}</UiText></span>
          {item.count ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-warning-fg">{item.count}</span> : null}
        </Link>
      ))}
    </div>
  );
}

/**
 * The admin home: an operations cockpit, not an analytics report (Blueprint V2 §K-Home). Top to bottom it answers "what's
 * waiting on me" (Action Center), "how is today going" (today's figures), "what just happened" (revenue + recent orders),
 * "is money and delivery healthy" (payments, courier), "what's about to run out" (stock), then a 30-day pulse. Deep
 * analysis lives in Analytics and is linked, not duplicated.
 */
export default function DashboardPage() {
  const { data: currentAdmin } = useCurrentAdmin();
  const admin = currentAdmin?.admin;
  const { can } = useCapabilities();
  const canAnalytics = can("analytics.view");
  const canOrders = can("orders.view");
  const canInventory = can("inventory.view");
  const canPayments = can("payments.view");
  // What this person does here (calls, packing, money, or everything) — Home shows that work first and leaves the rest out.
  const { focus, setFocus, options: focusOptions } = useHomeFocus();
  const everything = focus === "all";
  const showMoney = focus === "all" || focus === "money";
  const home = useHomeLayout();
  const shownCards = everything ? home.shown : HOME_CARD_IDS;
  /** A hidden card's figures aren't loaded either. */
  const shows = (id: HomeCardId) => shownCards.includes(id);

  // Computed after mount (not during render) so server markup and the first client paint match — `new Date()` depends
  // on the reader's clock/timezone and would otherwise risk a hydration mismatch.
  const [greeting, setGreeting] = useState("Welcome back");
  const [dateLabel, setDateLabel] = useState("");
  useEffect(() => {
    const now = new Date();
    const hour = now.getHours();
    setGreeting(hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");
    setDateLabel(formatStoreDate(now, { weekday: "long", month: "long", day: "numeric" }));
  }, []);

  const attention = useAttentionCounts();
  const canCustomers = can("customers.view");
  const [cartsOpen, setCartsOpen] = useState(false);
  const { orderStats, payments } = attention;

  // Orders waiting with a Risky courier record (2026-12-08) — stored checks only, never a courier call.
  const { data: courierTrust } = useQuery({ queryKey: ["courier-trust-report"], queryFn: analyticsApi.getCourierTrustReport, enabled: canOrders && showMoney, staleTime: 60_000 });
  const workStages = HOME_FOCUS_STAGES[focus];
  const workCounts = useWorkLineCounts(canOrders && workStages.length > 0);
  const { data: summary } = useQuery({ queryKey: ["analytics-summary"], queryFn: analyticsApi.getSummary, enabled: canAnalytics && everything });
  // One key per range, so the sparkline's 30 days and the chart's default 30D are a single request.
  const { data: revenue } = useQuery({
    queryKey: ["analytics-revenue", 30],
    queryFn: () => analyticsApi.getRevenueSeries(30),
    enabled: canAnalytics && everything,
  });
  // Below the fold (Blueprint V2 §performance): charts and tables start once the attention row has answered, so the
  // first requests on Home are the ones the owner reads first.
  const belowFold = everything && canAnalytics && !attention.loading;
  // Independent of the 30-day `revenue` above (the today card's sparkline) — drives only the chart's 7D/30D/90D filter.
  const [chartRange, setChartRange] = useState<RevenueRangeDays>(30);
  const { data: chartRevenue, isFetching: chartRevenueFetching } = useQuery({
    queryKey: ["analytics-revenue", chartRange],
    queryFn: () => analyticsApi.getRevenueSeries(chartRange),
    enabled: belowFold && shows("sales"),
  });
  // Polled every 30s so "on the site right now" stays current — the endpoint itself is cached only 15s server-side.
  const { data: activeVisitors } = useQuery({
    queryKey: ["analytics-active-visitors"],
    queryFn: analyticsApi.getActiveVisitors,
    enabled: canAnalytics && everything,
    refetchInterval: 30_000,
  });
  // Profit comes from the books (after goods, packing, courier, fees, ads and running costs), the figure Finance shows —
  // not the order lines' cost snapshots, which miss every line sold before its product had a cost.
  const canBooks = can("finance.view");
  const profitRange = useMemo(() => {
    const to = new Date().toLocaleDateString("en-CA");
    return { from: addDays(to, -29), to };
  }, []);
  const { data: profit } = useQuery({
    queryKey: booksApi.booksKeys.profitDaily(profitRange),
    queryFn: () => booksApi.getProfitByDay(profitRange),
    enabled: belowFold && canBooks && shows("today"),
    staleTime: 60_000,
  });
  const { data: funnel } = useQuery({
    queryKey: ["analytics-funnel"],
    queryFn: () => analyticsApi.getConversionFunnel(30),
    enabled: belowFold && shows("last30"),
  });
  const { data: cartAbandonment } = useQuery({
    queryKey: ["analytics-cart-abandonment"],
    queryFn: analyticsApi.getCartAbandonment,
    enabled: belowFold && shows("today"),
  });
  const { data: lowStock } = useQuery({ queryKey: ["analytics-low-stock"], queryFn: analyticsApi.getLowStock, enabled: belowFold && shows("runningOut") });
  const { data: demandForecast } = useQuery({
    queryKey: ["analytics-demand-forecast"],
    queryFn: () => analyticsApi.getDemandForecast(14, 6),
    enabled: belowFold && shows("runningOut"),
  });


  // The day's order work, in the order it happens (the same list as Orders › Today): first for a caller or a packer, under
  // the to-do list for the owner.
  const workSection = canOrders && workStages.length > 0 && (
    <section aria-label="Your work">
      <SectionHeader title={focus === "calls" ? "Calls" : focus === "packing" ? "Packing and parcels" : "Today's work"} action={<SectionLink href="/admin/orders/today"><UiText>Today&rsquo;s work</UiText></SectionLink>} />
      {workCounts.failed ? (
        <ErrorState description="The work counts didn't load. The orders list still works." onRetry={workCounts.refetch} />
      ) : (
        <WorkLine counts={workCounts} stages={workStages} hints={!everything} layout={everything ? "strip" : "list"} />
      )}
      {focus === "calls" && (
        <ShortcutRow
          items={[
            { href: "/admin/orders/calls", icon: PhoneMissed, label: "Missed calls", count: attention.callbacksOpen },
            { href: "/admin/orders/incomplete", icon: UserRoundX, label: "Incomplete orders" },
            { href: "/admin/orders?queue=followUpDue", icon: PhoneMissed, label: "Follow-ups due", count: orderStats?.followUpDue },
          ]}
        />
      )}
      {focus === "packing" && (
        <ShortcutRow
          items={[
            { href: "/admin/orders/dispatch", icon: ScanLine, label: "Dispatch scan" },
            { href: "/admin/orders/product-labels", icon: Tag, label: "Product labels" },
            { href: "/admin/orders/returns-in", icon: PackageOpen, label: "Returns in", count: orderStats?.queueCounts?.comingBack },
          ]}
        />
      )}
    </section>
  
  );

  // Every card Home has. One this person may not see, or that this view leaves out, is false.
  const cards: Record<HomeCardId, React.ReactNode> = {
    todo: showMoney && (
      <ActionCenter
        orderStats={orderStats}
        payments={payments}
        pendingReviews={attention.pendingReviews}
        unreadFeedback={attention.unreadFeedback}
        lowStockCount={summary?.lowStockCount}
        financeAlerts={attention.financeAlertCounts}
        financeAlertList={attention.financeAlertList}
        openErrors={attention.openErrors}
        possibleDuplicatePurchases={attention.possibleDuplicatePurchases}
        stockWaiting={attention.stockWaiting}
        parcelsToReceive={attention.parcelsToReceive}
        riskyCourierWaiting={courierTrust?.waiting.risky}
        loading={attention.loading}
      />
    ),
    work: everything && workSection,
    today: everything && (
      <section aria-label="Today">
        <SectionHeader title="Today" action={canOrders ? <SectionLink href="/admin/orders"><UiText>All orders</UiText></SectionLink> : undefined} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {orderStats && (revenue || !canAnalytics) ? (
            <MetricCard
              label="Net sales today"
              value={formatPriceWhole(orderStats.todayRevenue)}
              detail={`${orderStats.todayOrders} order${orderStats.todayOrders === 1 ? "" : "s"} today`}
              trendPct={summary ? computeTrendPct(summary.revenue30d, summary.revenuePrev30d) : undefined}
              trendLabel="30-day trend"
              sparkline={revenue?.series.slice(-14).map((p) => p.revenue)}
              href={canAnalytics ? "/admin/analytics/sales" : undefined}
            />
          ) : (
            <MetricCardSkeleton />
          )}
          {orderStats ? (
            <>
              <MetricCard label="Orders today" value={String(orderStats.todayOrders)} detail="Placed since midnight" href="/admin/orders" />
              <MetricCard
                label="To confirm"
                value={String(orderStats.pending)}
                detail="Pending or confirmed, not yet moving"
                tone={orderStats.pending > 0 ? "attention" : "default"}
                href="/admin/orders?status=PENDING,CONFIRMED"
              />
              {/* Profit sits beside today's sales (ChatGPT concept 02's Business row); follow-up calls are already in Needs action now. */}
              {canBooks ? (
                <MetricCard
                  label="Profit, last 30 days"
                  value={profit ? formatPrice(Math.round(profit.totals.profit)) : "—"}
                  detail={profit && profit.totals.marginPct !== null ? `${profit.totals.marginPct.toFixed(0)}% of sales, after every cost` : "From the books"}
                  href="/admin/finance/profit?view=30d"
                />
              ) : (
                <MetricCard
                  label="Follow-up calls due"
                  value={String(orderStats.followUpDue)}
                  detail="Callback time reached"
                  tone={orderStats.followUpDue > 0 ? "attention" : "default"}
                  href="/admin/orders?queue=followUpDue"
                />
              )}
            </>
          ) : (
            <>
              <MetricCardSkeleton />
              <MetricCardSkeleton />
              <MetricCardSkeleton />
            </>
          )}
        </div>
        <MetricStrip
          className="mt-4"
          items={[
            {
              label: "Payment success today",
              value: payments ? (payments.attemptsToday > 0 ? `${Math.round(payments.successRateTodayPct)}%` : "No attempts") : "—",
              href: canPayments ? "/admin/payments/overview" : undefined,
            },
            {
              label: "Abandoned carts",
              value: cartAbandonment ? `${cartAbandonment.cartCount} · ${formatPrice(cartAbandonment.potentialRevenue)}` : "—",
              onClick: canCustomers ? () => setCartsOpen(true) : undefined,
              href: !canCustomers && canAnalytics ? "/admin/analytics/products" : undefined,
            },
          ]}
        />
      </section>
    ),
    stock: everything && canInventory && <StockLine />,
    targets: everything && canAnalytics && (
      <section aria-label="This month's targets">
        <SectionHeader title="This month" action={<SectionLink href="/admin/analytics/overview"><UiText>Reports</UiText></SectionLink>} />
        <MonthTargets />
      </section>
    ),
    profit: showMoney && canBooks && (
      <section aria-label="Profit">
        <SectionHeader title="Profit" action={<SectionLink href="/admin/finance/profit"><UiText>Any period</UiText></SectionLink>} />
        <ProfitGlance />
      </section>
    ),
    sales: everything && (
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5 max-sm:gap-4">
        <div className="min-w-0 xl:col-span-3">
          <RevenueChartCard series={chartRevenue?.series} range={chartRange} onRangeChange={setChartRange} loading={chartRevenueFetching} />
        </div>
        <div className="min-w-0 xl:col-span-2">{canOrders && <RecentOrdersCard />}</div>
      </div>
    ),
    health: showMoney && (canPayments || canAnalytics) && (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        {canPayments && <PaymentsHealthCard data={payments} />}
        {canAnalytics && <CourierHealthCard courierLoss30d={summary?.courierLoss30d} />}
      </div>
    ),
    insights: everything && <InsightsStrip enabled={canAnalytics} />,
    runningOut: everything && canAnalytics && (
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 max-sm:gap-4">
        <Card className="min-w-0">
          <CardHeader className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CardTitle><UiText>Low stock</UiText></CardTitle>
              {lowStock && lowStock.variants.length > 0 && (
                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-fg">{lowStock.variants.length}</span>
              )}
            </div>
            {canInventory && <SectionLink href="/admin/inventory"><UiText>Inventory</UiText></SectionLink>}
          </CardHeader>
          <CardContent>
            {lowStock ? (
              <>
                <LowStockTable variants={lowStock.variants.slice(0, LOW_STOCK_SHOWN)} />
                {lowStock.variants.length > LOW_STOCK_SHOWN && (
                  <Link
                    href={canInventory ? "/admin/inventory" : "/admin/analytics/products?view=inventory"}
                    className="mt-3 flex items-center justify-center gap-1 rounded-lg py-2 text-sm font-medium text-accent hover:bg-accent/[0.06]"
                  >
                    <UiText>Show {lowStock.variants.length - LOW_STOCK_SHOWN} more</UiText>
                  </Link>
                )}
              </>
            ) : (
              <div className="h-40 rounded-xl ui-skeleton" />
            )}
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardHeader className="flex items-center justify-between gap-3">
            <CardTitle><UiText>Likely to sell out in 14 days</UiText></CardTitle>
            <SectionLink href="/admin/analytics/products?view=inventory"><UiText>Forecast</UiText></SectionLink>
          </CardHeader>
          <CardContent>
            {demandForecast ? <DemandForecastTable variants={demandForecast.variants} /> : <div className="h-40 rounded-xl ui-skeleton" />}
          </CardContent>
        </Card>
      </div>
    ),
    last30: everything && canAnalytics && (
      <section aria-label="Last 30 days">
        <SectionHeader title="Last 30 days" action={<SectionLink href="/admin/analytics/overview"><UiText>Open Analytics</UiText></SectionLink>} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Net sales"
            value={summary ? formatPrice(summary.revenue30d) : "—"}
            trendPct={summary ? computeTrendPct(summary.revenue30d, summary.revenuePrev30d) : undefined}
            trendLabel="vs previous 30 days"
            href="/admin/analytics/sales"
          />
          <MetricCard
            label="Orders"
            value={summary ? String(summary.orders30d) : "—"}
            trendPct={summary ? computeTrendPct(summary.orders30d, summary.ordersPrev30d) : undefined}
            trendLabel="vs previous 30 days"
            href="/admin/analytics/sales"
          />
          <MetricCard
            label="Average order value"
            value={summary ? formatPrice(Math.round(summary.aov30d)) : "—"}
            trendPct={summary ? computeTrendPct(summary.aov30d, summary.aovPrev30d) : undefined}
            trendLabel="vs previous 30 days"
            href="/admin/analytics/sales"
          />
          <MetricCard
            label="Visitors"
            value={summary ? String(summary.uniqueVisitors30d) : "—"}
            detail={funnel ? `${funnel.conversionRate.toFixed(1)}% conversion (orders ÷ sessions)` : undefined}
            trendPct={summary ? computeTrendPct(summary.uniqueVisitors30d, summary.uniqueVisitorsPrev30d) : undefined}
            href="/admin/analytics/marketing?view=visitors"
          />
        </div>
      </section>
    ),
  };

  return (
    <div className="space-y-10 lg:space-y-7 max-sm:space-y-6">
      {/* Greeting — a plain large title on the canvas, the page's one primary action beside it */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-fg sm:leading-10">
            <UiText>{greeting}</UiText>
            {admin ? `, ${firstName(admin.name)}` : ""}
          </h1>
          <p className="mt-0.5 text-sm text-fg-muted">{dateLabel || " "}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          {everything && activeVisitors && (
            <Link
              href={canAnalytics ? "/admin/analytics/marketing?view=visitors" : "#"}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-surface px-3 sm:px-3.5 text-sm font-medium text-fg-muted shadow ring-1 ring-line transition-colors hover:text-fg"
            >
              <span className="relative flex h-2 w-2 shrink-0">
                {activeVisitors.count > 0 && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success-solid opacity-60" />}
                <span className={cn("relative inline-flex h-2 w-2 rounded-full", activeVisitors.count > 0 ? "bg-success-solid" : "bg-line-strong")} />
              </span>
              <UiText>{activeVisitors.count} on the store now</UiText>
            </Link>
          )}
          {everything && <ArrangeHomeButton home={home} available={(id) => Boolean(cards[id])} className="max-sm:hidden" />}
          {(everything || focus === "calls") && (
            <PermissionGate capability="orders.manage">
              <Link href="/admin/orders/new" className={buttonVariants({ variant: "primary" })}>
                <Plus size={16} aria-hidden="true" /> <UiText>Create order</UiText>
              </Link>
            </PermissionGate>
          )}
        </div>
      </header>

      {focusOptions.length > 2 && (
        <SegmentedControl<HomeFocus>
          aria-label="Show work for"
          size="md"
          className="-mt-4 lg:-mt-2"
          options={focusOptions}
          value={focus}
          onChange={setFocus}
        />
      )}

      {/* My work: only when something with your name on it is due — a quiet Home stays quiet. */}
      {(attention.tasksDue ?? 0) > 0 && (
        <Link
          href="/admin/tasks"
          data-testid="home-my-work"
          className="-mt-4 flex items-center gap-3 rounded-xl bg-surface px-4 py-3 text-sm shadow-sm ring-1 ring-line transition-colors hover:ring-line-strong lg:-mt-2"
        >
          <CheckSquare size={18} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="min-w-0 flex-1 font-medium text-fg">
            <UiText>{attention.tasksDue === 1 ? "1 follow-up is due today or late" : `${attention.tasksDue} follow-ups are due today or late`}</UiText>
          </span>
          <span className="shrink-0 text-fg-muted"><UiText>My work →</UiText></span>
        </Link>
      )}

      {/* 0 — Calls or packing: that person's work comes first */}
      {!everything && workSection}

      {/* The cards, in this person's order (Arrange). Calls, Packing and Money keep the built-in one. */}
      {shownCards.map((id) => cards[id] && <Fragment key={id}>{cards[id]}</Fragment>)}
      {/* On a phone the header has no room for it, so it closes the page. */}
      {everything && <ArrangeHomeButton home={home} available={(id) => Boolean(cards[id])} className="w-full sm:hidden" />}

      {canCustomers && <AbandonedCartsDrawer open={cartsOpen} onClose={() => setCartsOpen(false)} />}
    </div>
  );
}
