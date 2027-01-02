"use client";

import { useQuery } from "@tanstack/react-query";
import { Info, ShoppingBag, Percent, Truck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { codeLabel, courierStatusLabel, formatPrice, formatPriceWhole, orderStatusLabel } from "@/lib/format";
import { paymentMethodLabel } from "@/components/admin/orders/order-filters";
import { useBiDateRange } from "@/components/admin/bi-date-range-context";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";

function toBarItems<T>(rows: T[] | undefined, opts: { key: (r: T) => string; label: (r: T) => string; value: (r: T) => number; valueLabel: (r: T) => string }): RankedBarListItem[] {
  return (rows ?? []).map((r) => ({ key: opts.key(r), label: opts.label(r), value: opts.value(r), valueLabel: opts.valueLabel(r) }));
}

/** Why the courier's trip was lost (CourierLossReason). */
const LOSS_REASON: Record<string, string> = { CANCELLED_POST_BOOKING: "Cancelled after booking", PARTIAL_RETURN: "Part of the parcel came back" };

export default function SalesIntelligencePage() {
  // Driven by the shared BI date-range picker (app/admin/(shell)/bi/layout.tsx) — see the same
  // note in visitors/page.tsx.
  const { range } = useBiDateRange();
  const t = useUiWords();
  const rangeKey = `${range.from.toISOString()}:${range.to.toISOString()}`;

  const { data: statusCounts } = useQuery({ queryKey: ["bi-sales-status"], queryFn: analyticsApi.getOrderStatusCounts });
  const { data: paymentMethod } = useQuery({
    queryKey: ["bi-sales-payment", rangeKey],
    queryFn: () => analyticsApi.getFavoritePaymentMethod(undefined, range.from, range.to),
  });
  const { data: discounts } = useQuery({
    queryKey: ["bi-sales-discounts", rangeKey],
    queryFn: () => analyticsApi.getDiscountUsageBreakdown(undefined, range.from, range.to),
  });
  const { data: returns } = useQuery({
    queryKey: ["bi-sales-returns", rangeKey],
    queryFn: () => analyticsApi.getReturnRequestAnalytics(undefined, range.from, range.to),
  });
  const { data: courier } = useQuery({
    queryKey: ["bi-sales-courier", rangeKey],
    queryFn: () => analyticsApi.getCourierPerformance(undefined, range.from, range.to),
  });

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div>
        <h2 className="ui-heading"><UiText>Sales insights</UiText></h2>
        <p className="mt-1 text-sm text-fg-muted"><UiText>Order mix, discounts, returns, and how well the courier is actually performing.</UiText></p>
      </div>

      {/* Order mix */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Orders by status (lifetime)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(statusCounts && [...statusCounts.counts].sort((x, y) => y.count - x.count), { key: (c) => c.status, label: (c) => t(orderStatusLabel(c.status)), value: (c) => c.count, valueLabel: (c) => c.count.toLocaleString(DISPLAY_LOCALE) })}
              emptyLabel="No orders yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Payment method (COD vs. prepaid)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(paymentMethod?.methods, { key: (m) => m.method, label: (m) => t(paymentMethodLabel(m.method)), value: (m) => m.orders, valueLabel: (m) => `${m.orders} · ${formatPrice(m.revenue)}` })}
              emptyLabel="No orders recorded yet for this range."
            />
          </CardContent>
        </Card>
      </section>

      {/* Discounts */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Discount usage</UiText></h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          {!discounts ? (
            Array.from({ length: 4 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Orders with a discount" value={`${discounts.ordersWithDiscount} / ${discounts.totalOrders}`} icon={<Percent size={18} />} />
              <StatTile label="Discounted order rate" value={`${discounts.discountedOrderRatePct.toFixed(1)}%`} icon={<Percent size={18} />} />
              <StatTile label="Coupon discount given" value={formatPriceWhole(discounts.couponDiscountTotal)} icon={<Percent size={18} />} />
              <StatTile label="Bundle discount given" value={formatPriceWhole(discounts.bundleDiscountTotal)} icon={<Percent size={18} />} />
            </>
          )}
        </div>
      </section>

      {/* Returns & exchanges */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Return / exchange requests</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!returns || returns.byTypeStatus.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No return or exchange requests yet for this range.</UiText></p>
            ) : (
              <Table className="min-w-[380px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Type</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Status</UiText></th>
                    <th className="pb-2"><UiText>Count</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {returns.byTypeStatus.map((r) => (
                    <tr key={`${r.type}-${r.status}`} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 text-fg"><UiText>{codeLabel(r.type)}</UiText></td>
                      <td className="py-2 pr-4 text-fg-muted"><UiText>{codeLabel(r.status)}</UiText></td>
                      <td className="py-2 text-fg">{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Most common reasons</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(returns?.topReasons, { key: (r) => r.reason, label: (r) => r.reason, value: (r) => r.count, valueLabel: (r) => String(r.count) })}
              emptyLabel="No reasons recorded yet for this range."
            />
            <p className="mt-3 text-xs text-fg-subtle"><UiText>Reasons are free text typed by the customer — only exact repeats group together.</UiText></p>
          </CardContent>
        </Card>
      </section>

      {/* Courier */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Courier delivery outcomes</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(courier?.byStatus, { key: (s) => s.status, label: (s) => t(courierStatusLabel(s.status)), value: (s) => s.count, valueLabel: (s) => String(s.count) })}
              emptyLabel="No orders booked with the courier yet for this range."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Courier round-trip losses</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-warning-soft text-warning-fg">
                <Truck size={18} />
              </div>
              <div>
                <p className="text-xs font-semibold text-fg-subtle"><UiText>Total loss</UiText></p>
                <p className="text-xl font-semibold tabular-nums text-fg">{courier ? formatPrice(courier.totalLoss) : "—"}</p>
              </div>
            </div>
            <RankedBarList
              items={toBarItems(courier?.lossByReason, { key: (r) => r.reason, label: (r) => t(LOSS_REASON[r.reason] ?? codeLabel(r.reason)), value: (r) => r.amount, valueLabel: (r) => `${formatPrice(r.amount)} · ${r.count}` })}
              emptyLabel="No courier losses recorded yet for this range."
            />
            <p className="mt-3 text-xs text-fg-subtle">
              <UiText>An admin-configured estimate (Steadfast exposes no real per-order fee) — see Settings for the rate used.</UiText>
            </p>
          </CardContent>
        </Card>
      </section>

      <Card className="flex items-start gap-3 border-info-100 bg-info-soft/60 p-4">
        <Info size={18} className="mt-0.5 shrink-0 text-info-fg" />
        <p className="text-sm text-info-fg">
          <ShoppingBag size={14} className="mr-1 inline" />
          <UiText>Order fulfillment speed (placed → shipped → delivered) lives under Operational Analytics, alongside admin activity — it&apos;s a
          process metric, not a sales one.</UiText>
        </p>
      </Card>
    </div>
  );
}
