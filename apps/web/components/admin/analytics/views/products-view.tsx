"use client";

import { DISPLAY_LOCALE, formatVariantLabel } from "@clothing-brand/shared";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Info, ShoppingCart, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import { DemandForecastTable } from "@/components/admin/demand-forecast-table";
import { SlowMovingTable } from "@/components/admin/slow-moving-table";
import { ProductSalesHeatmap } from "@/components/admin/product-sales-heatmap";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { productEditHref } from "@/lib/admin-routes";
import { UiText } from "@/components/ui/ui-text";

type RangeOption = 7 | 30 | 90 | "all";
const RANGE_OPTIONS: RangeOption[] = [7, 30, 90, "all"];

function toBarItems<T>(
  rows: T[] | undefined,
  opts: { key: (r: T) => string; label: (r: T) => string; value: (r: T) => number; valueLabel: (r: T) => string; href?: (r: T) => string | null },
): RankedBarListItem[] {
  return (rows ?? []).map((r) => ({ key: opts.key(r), label: opts.label(r), value: opts.value(r), valueLabel: opts.valueLabel(r), href: opts.href?.(r) ?? undefined }));
}


export default function ProductIntelligencePage() {
  const [range, setRange] = useState<RangeOption>(30);
  const apiDays = range === "all" ? undefined : range;
  const legacyDays = range === "all" ? 365 : range;

  const { data: mostViewed } = useQuery({ queryKey: ["bi-products-most-viewed", legacyDays], queryFn: () => analyticsApi.getMostViewedProducts(legacyDays, 8) });
  const { data: mostWishlisted } = useQuery({ queryKey: ["bi-products-wishlisted"], queryFn: () => analyticsApi.getMostWishlisted(8) });
  const { data: mostAdded } = useQuery({ queryKey: ["bi-products-added", apiDays], queryFn: () => analyticsApi.getMostAddedToCart(apiDays, 8) });
  const { data: topBrands } = useQuery({ queryKey: ["bi-products-top-brands", legacyDays], queryFn: () => analyticsApi.getTopBrands(legacyDays, 8) });
  const { data: trending } = useQuery({ queryKey: ["analytics-trending-products"], queryFn: () => analyticsApi.getTrendingProducts(8) });
  const { data: cartAbandonment } = useQuery({ queryKey: ["analytics-cart-abandonment"], queryFn: analyticsApi.getCartAbandonment });
  const { data: mostRemoved } = useQuery({ queryKey: ["bi-products-removed", apiDays], queryFn: () => analyticsApi.getMostRemovedFromCart(apiDays, 8) });

  const { data: conversion } = useQuery({ queryKey: ["bi-products-conversion", apiDays], queryFn: () => analyticsApi.getProductConversionRates(apiDays) });

  const { data: topRevenue } = useQuery({ queryKey: ["bi-products-revenue", legacyDays], queryFn: () => analyticsApi.getTopProducts(legacyDays, 8) });
  const { data: topProfit } = useQuery({ queryKey: ["bi-products-profit", apiDays], queryFn: () => analyticsApi.getHighestProfitProducts(apiDays, 8) });

  const { data: risk } = useQuery({ queryKey: ["bi-products-risk", apiDays], queryFn: () => analyticsApi.getProductRiskMetrics(apiDays, 10) });

  const { data: fbt } = useQuery({ queryKey: ["bi-products-fbt", apiDays], queryFn: () => analyticsApi.getFrequentlyBoughtTogetherPairs(apiDays, 8) });

  const { data: variants } = useQuery({ queryKey: ["bi-products-variants", apiDays], queryFn: () => analyticsApi.getVariantPerformance(apiDays, 10) });
  const { data: sizeColor } = useQuery({ queryKey: ["bi-products-size-color", apiDays], queryFn: () => analyticsApi.getSizeColorPerformance(apiDays) });

  const { data: heatmap } = useQuery({ queryKey: ["bi-products-heatmap"], queryFn: () => analyticsApi.getProductSalesHeatmap(14, 10) });

  const { data: turnover } = useQuery({ queryKey: ["bi-products-turnover", apiDays], queryFn: () => analyticsApi.getInventoryTurnover(apiDays, 8) });
  const { data: demandForecast } = useQuery({ queryKey: ["bi-products-demand-forecast"], queryFn: () => analyticsApi.getDemandForecast(14, 10) });
  const { data: slowMoving } = useQuery({ queryKey: ["bi-products-slow-moving", legacyDays], queryFn: () => analyticsApi.getSlowMovingProducts(legacyDays, 10) });

  const conversionSorted = conversion?.products ?? [];
  const topConverting = conversionSorted.slice(0, 10);
  const bottomConverting = [...conversionSorted].reverse().slice(0, 10);

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="ui-heading"><UiText>Product insights</UiText></h2>
          <p className="mt-1 text-sm text-fg-muted"><UiText>Which products earn attention, which convert it, and which need restocking.</UiText></p>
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

      {/* Interest */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Most viewed</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(mostViewed?.products, {
                key: (p) => p.id,
                label: (p) => p.name,
                value: (p) => p.views,
                valueLabel: (p) => p.views.toLocaleString(DISPLAY_LOCALE),
                href: (p) => productEditHref(p.id),
              })}
              emptyLabel="No views recorded yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Most wishlisted (lifetime)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(mostWishlisted?.products, {
                key: (p) => p.id,
                label: (p) => p.name,
                value: (p) => p.count,
                valueLabel: (p) => p.count.toLocaleString(DISPLAY_LOCALE),
                href: (p) => productEditHref(p.id),
              })}
              emptyLabel="No wishlist activity yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Most added to cart</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(mostAdded?.products, {
                key: (p) => p.id,
                label: (p) => p.name,
                value: (p) => p.count,
                valueLabel: (p) => p.count.toLocaleString(DISPLAY_LOCALE),
                href: (p) => productEditHref(p.id),
              })}
              emptyLabel="No add-to-cart activity yet for this range."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Most removed from cart</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(mostRemoved?.products, {
                key: (p) => p.id,
                label: (p) => p.name,
                value: (p) => p.count,
                valueLabel: (p) => p.count.toLocaleString(DISPLAY_LOCALE),
                href: (p) => productEditHref(p.id),
              })}
              emptyLabel="No cart-removal activity yet for this range."
            />
          </CardContent>
        </Card>
      </section>

      {/* Conversion */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Highest conversion (views → orders)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(topConverting, {
                key: (p) => p.id,
                label: (p) => p.name,
                value: (p) => p.conversionRatePct,
                valueLabel: (p) => `${p.conversionRatePct.toFixed(1)}%`,
                href: (p) => productEditHref(p.id),
              })}
              emptyLabel="Not enough view data yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Lowest conversion</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(bottomConverting, {
                key: (p) => p.id,
                label: (p) => p.name,
                value: (p) => Math.max(p.conversionRatePct, 0.01),
                valueLabel: (p) => `${p.conversionRatePct.toFixed(1)}%`,
                href: (p) => productEditHref(p.id),
              })}
              emptyLabel="Not enough view data yet."
            />
          </CardContent>
        </Card>
      </section>

      {/* Revenue & Profit */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>{`Highest net merchandise sales (${range === "all" ? "365d" : `${range}D`})`}</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(topRevenue?.products, {
                key: (p) => p.productId ?? p.name,
                label: (p) => p.name,
                value: (p) => p.revenue,
                valueLabel: (p) => formatPrice(p.revenue),
                href: (p) => (p.productId ? productEditHref(p.productId) : null),
              })}
              emptyLabel="No sales recorded yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Highest profit (recorded cost)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(topProfit?.products, {
                key: (p) => p.id,
                label: (p) => p.name,
                value: (p) => p.profit,
                valueLabel: (p) => formatPrice(p.profit),
                href: (p) => productEditHref(p.id),
              })}
              emptyLabel="No sales recorded yet."
            />
            <p className="mt-3 text-xs text-fg-subtle"><UiText>Profit uses the cost recorded on each order line when it was sold (excluding VAT); lines with no recorded cost are left out.</UiText></p>
          </CardContent>
        </Card>
      </section>

      {/* Risk */}
      <section>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Return &amp; refund risk</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!risk || risk.products.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No orders recorded yet for this range.</UiText></p>
            ) : (
              <Table className="min-w-[560px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Product</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Return rate</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Refund rate (order-level)</UiText></th>
                    <th className="pb-2"><UiText>Orders</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {risk.products.map((p) => (
                    <tr key={p.id} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-medium text-fg">
                        <Link href={productEditHref(p.id)} className="hover:text-fg-muted">
                          {p.name}
                        </Link>
                      </td>
                      <td className={cn("py-2 pr-4", p.returnRatePct > 20 ? "font-medium text-danger-fg" : "text-fg-muted")}>
                        {p.returnRatePct.toFixed(1)}%
                      </td>
                      <td className={cn("py-2 pr-4", p.refundRatePct > 20 ? "font-medium text-danger-fg" : "text-fg-muted")}>
                        {p.refundRatePct.toFixed(1)}%
                      </td>
                      <td className="py-2 text-fg-muted">{p.totalOrders}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <p className="mt-3 text-xs text-fg-subtle">
              <UiText>Refund rate is an order-level signal (of orders containing this product, how many ended up fully refunded) — not an exact
              per-item figure, since refunds aren&apos;t recorded per line item.</UiText>
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Cross-sell */}
      <section>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Frequently bought together</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {!fbt || fbt.pairs.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>Not enough multi-product orders yet to detect pairs.</UiText></p>
            ) : (
              <ul className="divide-y divide-ink-50">
                {fbt.pairs.map((pair, i) => (
                  <li key={i} className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-fg">
                      {pair.productA} <span className="text-fg-subtle">+</span> {pair.productB}
                    </span>
                    <span className="font-semibold tabular-nums text-fg-muted"><UiText>{pair.coCount} orders</UiText></span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Variant Intelligence */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle><UiText>Variant (SKU) performance</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!variants || variants.variants.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No sales recorded yet for this range.</UiText></p>
            ) : (
              <Table className="min-w-[560px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>SKU</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Product</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Size / Color</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Units sold</UiText></th>
                    <th className="pb-2"><UiText>Net merchandise sales</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {variants.variants.map((v) => (
                    <tr key={v.sku} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-mono text-xs text-fg-muted">{v.sku}</td>
                      <td className="py-2 pr-4 text-fg">{v.productName}</td>
                      <td className="py-2 pr-4 text-fg-muted">
                        {formatVariantLabel(v.size, v.color)}
                      </td>
                      <td className="py-2 pr-4 text-fg-muted">{v.unitsSold}</td>
                      <td className="py-2 text-fg">{formatPrice(v.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Size performance</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(sizeColor?.sizes, {
                key: (s) => s.value,
                label: (s) => s.value,
                value: (s) => s.unitsSold,
                valueLabel: (s) => `${s.unitsSold} · ${formatPrice(s.revenue)}`,
              })}
              emptyLabel="No sales recorded yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Color performance</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(sizeColor?.colors, {
                key: (c) => c.value,
                label: (c) => c.value,
                value: (c) => c.unitsSold,
                valueLabel: (c) => `${c.unitsSold} · ${formatPrice(c.revenue)}`,
              })}
              emptyLabel="No sales recorded yet."
            />
          </CardContent>
        </Card>
      </section>

      {/* Sales heatmap */}
      <section>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Product sales heatmap (top 10 × last 14 days)</UiText></CardTitle>
          </CardHeader>
          <CardContent>{heatmap && <ProductSalesHeatmap data={heatmap} />}</CardContent>
        </Card>
      </section>

      {/* Inventory Intelligence */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Inventory turnover</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(turnover?.products, {
                key: (p) => p.id,
                label: (p) => p.name,
                value: (p) => p.turnoverRatio,
                valueLabel: (p) => `${p.turnoverRatio.toFixed(2)}x`,
                href: (p) => productEditHref(p.id),
              })}
              emptyLabel="No turnover data yet — needs both sales and cost-priced stock on hand."
            />
            <p className="mt-3 text-xs text-fg-subtle"><UiText>Recorded COGS sold ÷ current inventory value (stock held now at current cost) — a practical stand-in for average inventory, since stock isn&apos;t snapshotted over time.</UiText></p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Restock prediction</UiText></CardTitle>
          </CardHeader>
          <CardContent>{demandForecast && <DemandForecastTable variants={demandForecast.variants} />}</CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle><UiText>{`Dead stock (${range === "all" ? "365d" : `${range}D`})`}</UiText></CardTitle>
          </CardHeader>
          <CardContent>{slowMoving && <SlowMovingTable products={slowMoving.products} />}</CardContent>
        </Card>
      </section>

      {/* Moved here from the dashboard's old "Catalog Performance" tab. */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>{`Top brands (${range === "all" ? "365d" : `${range}D`})`}</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {topBrands && (
              <RankedBarList
                emptyLabel="No sales in this period yet."
                items={topBrands.brands.map((b) => ({
                  key: b.name,
                  label: b.name,
                  value: b.revenue,
                  valueLabel: formatPrice(b.revenue),
                  subLabel: `${b.quantitySold} sold`,
                }))}
              />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp size={16} className="text-fg-muted" /> <UiText>Trending (views, this week vs. last)</UiText>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {trending && (
              <RankedBarList
                emptyLabel="No product views logged this week yet."
                items={trending.products.map((p) => ({
                  key: p.id,
                  label: p.name,
                  value: p.recentViews,
                  valueLabel: `${p.recentViews} views (${p.growthPct >= 0 ? "+" : ""}${p.growthPct.toFixed(0)}%)`,
                  subLabel: `prior week: ${p.priorViews} views`,
                }))}
              />
            )}
          </CardContent>
        </Card>
        <Card className="flex items-center gap-4 p-5 lg:col-span-2">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-warning-soft text-warning-fg">
            <ShoppingCart size={20} />
          </span>
          <div>
            <p className="text-xs font-semibold text-fg-subtle"><UiText>Abandoned carts</UiText></p>
            <p className="mt-0.5 text-xl font-semibold tabular-nums text-fg">
              <UiText>{cartAbandonment ? `${cartAbandonment.cartCount} carts · ${formatPrice(cartAbandonment.potentialRevenue)} potential` : "—"}</UiText>
            </p>
          </div>
        </Card>
      </section>

      <Card className="flex items-start gap-3 border-info-100 bg-info-soft/60 p-4">
        <Info size={18} className="mt-0.5 shrink-0 text-info-fg" />
        <p className="text-sm text-info-fg">
          <UiText>Highest CTR and Most Clicked aren&apos;t shown yet — they need impression tracking (was a product shown vs. clicked) across every
          product card store-wide, which doesn&apos;t exist today. Planned as a focused follow-up.</UiText>
        </p>
      </Card>
    </div>
  );
}
