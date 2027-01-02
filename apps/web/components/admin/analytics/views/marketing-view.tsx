"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Info, Gift, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { formatPrice, formatStoreDate, CAMPAIGN_CHANNEL_LABEL, codeLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { channelName } from "@/lib/admin/sentence-words";

type RangeOption = 7 | 30 | 90 | "all";
const RANGE_OPTIONS: RangeOption[] = [7, 30, 90, "all"];

function toBarItems<T>(rows: T[] | undefined, opts: { key: (r: T) => string; label: (r: T) => string; value: (r: T) => number; valueLabel: (r: T) => string }): RankedBarListItem[] {
  return (rows ?? []).map((r) => ({ key: opts.key(r), label: opts.label(r), value: opts.value(r), valueLabel: opts.valueLabel(r) }));
}

export default function MarketingIntelligencePage() {
  const t = useUiWords();
  const [range, setRange] = useState<RangeOption>(30);
  const apiDays = range === "all" ? undefined : range;
  const legacyDays = range === "all" ? 365 : range;

  const { data: sources } = useQuery({ queryKey: ["bi-marketing-sources", legacyDays], queryFn: () => analyticsApi.getTrafficSources(legacyDays, 8) });
  const { data: campaigns } = useQuery({ queryKey: ["bi-marketing-campaigns", legacyDays], queryFn: () => analyticsApi.getCampaignPerformance(legacyDays, 8) });

  const { data: coupons } = useQuery({ queryKey: ["bi-marketing-coupons", apiDays], queryFn: () => analyticsApi.getCouponEffectiveness(apiDays, 10) });
  const { data: bundles } = useQuery({ queryKey: ["bi-marketing-bundles", apiDays], queryFn: () => analyticsApi.getBundlePerformance(apiDays, 10) });
  const { data: flashSales } = useQuery({ queryKey: ["bi-marketing-flash-sales"], queryFn: () => analyticsApi.getFlashSalePerformance(10) });
  const { data: delivery } = useQuery({ queryKey: ["bi-marketing-delivery"], queryFn: () => analyticsApi.getCampaignDeliveryStats(10) });
  const { data: loyalty } = useQuery({ queryKey: ["bi-marketing-loyalty"], queryFn: analyticsApi.getLoyaltyPointsOverview });

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="ui-heading"><UiText>Marketing insights</UiText></h2>
          <p className="mt-1 text-sm text-fg-muted"><UiText>Where traffic comes from, and what coupons, bundles, sales, and campaigns actually earn.</UiText></p>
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

      {/* Attribution */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Traffic sources</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(sources?.sources, { key: (s) => s.source, label: (s) => channelName(t, s.source), value: (s) => s.sessions, valueLabel: (s) => `${s.sessions} sessions` })}
              emptyLabel="No visits recorded for this range."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Campaign performance (realised net sales)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(campaigns?.campaigns, { key: (c) => c.campaign, label: (c) => c.campaign, value: (c) => c.revenue, valueLabel: (c) => formatPrice(c.revenue) })}
              emptyLabel="No campaign-attributed sales yet for this range."
            />
          </CardContent>
        </Card>
      </section>

      {/* Promotions */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Coupon effectiveness</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!coupons || coupons.coupons.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No coupon redemptions yet for this range.</UiText></p>
            ) : (
              <Table className="min-w-[420px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Code</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Orders</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Discount given</UiText></th>
                    <th className="pb-2"><UiText>Realised net sales</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {coupons.coupons.map((c) => (
                    <tr key={c.code} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-mono text-xs font-medium text-fg">{c.code}</td>
                      <td className="py-2 pr-4 text-fg-muted">{c.orders}</td>
                      <td className="py-2 pr-4 text-fg-muted">{formatPrice(c.discountGiven)}</td>
                      <td className="py-2 text-fg">{formatPrice(c.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Bundle performance</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!bundles || bundles.bundles.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No bundle redemptions yet for this range.</UiText></p>
            ) : (
              <Table className="min-w-[420px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Bundle</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Orders</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Discount given</UiText></th>
                    <th className="pb-2"><UiText>Realised net sales</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {bundles.bundles.map((b) => (
                    <tr key={b.name} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-medium text-fg">{b.name}</td>
                      <td className="py-2 pr-4 text-fg-muted">{b.orders}</td>
                      <td className="py-2 pr-4 text-fg-muted">{formatPrice(b.discountGiven)}</td>
                      <td className="py-2 text-fg">{formatPrice(b.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      <section>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Flash sale performance</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!flashSales || flashSales.sales.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No flash sales scheduled yet.</UiText></p>
            ) : (
              <Table className="min-w-[560px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Sale</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Window</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Units sold</UiText></th>
                    <th className="pb-2"><UiText>Net merchandise sales</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {flashSales.sales.map((s) => (
                    <tr key={s.id} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-medium text-fg">{s.name}</td>
                      <td className="py-2 pr-4 text-xs text-fg-muted">
                        {formatStoreDate(s.startsAt, { month: "short", day: "numeric" })} –{" "}
                        {formatStoreDate(s.endsAt, { month: "short", day: "numeric" })}
                      </td>
                      <td className="py-2 pr-4 text-fg-muted">{s.unitsSold}</td>
                      <td className="py-2 text-fg">{formatPrice(s.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Sends & loyalty */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Email / SMS / push delivery</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!delivery || delivery.campaigns.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No campaigns sent yet.</UiText></p>
            ) : (
              <Table className="min-w-[480px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Campaign</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Channel</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Sent</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Failed</UiText></th>
                    <th className="pb-2"><UiText>Delivery rate</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {delivery.campaigns.map((c) => (
                    <tr key={c.id} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-medium text-fg">{c.name}</td>
                      <td className="py-2 pr-4 text-fg-muted"><UiText>{CAMPAIGN_CHANNEL_LABEL[c.channel] ?? codeLabel(c.channel)}</UiText></td>
                      <td className="py-2 pr-4 text-fg-muted">{c.sent}</td>
                      <td className={cn("py-2 pr-4", c.failed > 0 ? "font-medium text-danger-fg" : "text-fg-muted")}>{c.failed}</td>
                      <td className="py-2 text-fg">{c.total > 0 ? `${((c.sent / c.total) * 100).toFixed(0)}%` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Reward points (lifetime)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3">
              {!loyalty ? (
                Array.from({ length: 4 }).map((_, i) => <StatTileSkeleton key={i} />)
              ) : (
                <>
                  <StatTile label="Points issued" value={loyalty.issued.toLocaleString(DISPLAY_LOCALE)} icon={<Gift size={18} />} />
                  <StatTile label="Points redeemed" value={loyalty.redeemed.toLocaleString(DISPLAY_LOCALE)} icon={<Gift size={18} />} />
                  <StatTile label="Outstanding balance" value={loyalty.outstanding.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} tone="accent" />
                  <StatTile label="Customers with a balance" value={loyalty.customersWithBalance.toLocaleString(DISPLAY_LOCALE)} icon={<Wallet size={18} />} />
                </>
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      <Card className="flex items-start gap-3 border-info-100 bg-info-soft/60 p-4">
        <Info size={18} className="mt-0.5 shrink-0 text-info-fg" />
        <p className="text-sm text-info-fg">
          <UiText>No referral program exists in this store today — nothing to report there. Flash sale figures count sales of a sale&apos;s products
          placed during that sale&apos;s own active window, not all-time sales of those products.</UiText>
        </p>
      </Card>
    </div>
  );
}
