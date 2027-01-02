"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Info, Heart, Star, MessageSquare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { codeLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";

type RangeOption = 7 | 30 | 90 | "all";
const RANGE_OPTIONS: RangeOption[] = [7, 30, 90, "all"];

function toBarItems<T>(rows: T[] | undefined, opts: { key: (r: T) => string; label: (r: T) => string; value: (r: T) => number; valueLabel: (r: T) => string }): RankedBarListItem[] {
  return (rows ?? []).map((r) => ({ key: opts.key(r), label: opts.label(r), value: opts.value(r), valueLabel: opts.valueLabel(r) }));
}

export default function UserBehaviorPage() {
  const t = useUiWords();
  const [range, setRange] = useState<RangeOption>(30);
  const apiDays = range === "all" ? undefined : range;

  const { data: mostWishlisted } = useQuery({ queryKey: ["bi-behavior-wishlisted"], queryFn: () => analyticsApi.getMostWishlisted(8) });
  const { data: wishlistConv } = useQuery({ queryKey: ["bi-behavior-wishlist-conv", apiDays], queryFn: () => analyticsApi.getWishlistConversion(apiDays) });

  const { data: reviews } = useQuery({ queryKey: ["bi-behavior-reviews", apiDays], queryFn: () => analyticsApi.getReviewBehaviorStats(apiDays) });
  const { data: feedback } = useQuery({ queryKey: ["bi-behavior-feedback", apiDays], queryFn: () => analyticsApi.getFeedbackVolume(apiDays) });

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="ui-heading"><UiText>User behaviour</UiText></h2>
          <p className="mt-1 text-sm text-fg-muted"><UiText>Wishlisting, reviewing, and reaching out — the signals customers leave beyond a purchase.</UiText></p>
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

      {/* Wishlist */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Most wishlisted (lifetime)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(mostWishlisted?.products, { key: (p) => p.id, label: (p) => p.name, value: (p) => p.count, valueLabel: (p) => p.count.toLocaleString(DISPLAY_LOCALE) })}
              emptyLabel="No wishlist activity yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Wishlist → purchase conversion</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {!wishlistConv ? (
              <StatTileSkeleton />
            ) : (
              <div className="grid grid-cols-3 gap-3">
                <StatTile label="Wishlisted" value={wishlistConv.totalWishlisted.toLocaleString(DISPLAY_LOCALE)} icon={<Heart size={18} />} />
                <StatTile label="Later bought" value={wishlistConv.converted.toLocaleString(DISPLAY_LOCALE)} icon={<Heart size={18} />} />
                <StatTile label="Conversion" value={`${wishlistConv.conversionRatePct.toFixed(1)}%`} icon={<Heart size={18} />} tone="accent" />
              </div>
            )}
            <p className="mt-3 text-xs text-fg-subtle"><UiText>Matched by product (not exact variant) — the customer may buy a different size or color than the one they wishlisted.</UiText></p>
          </CardContent>
        </Card>
      </section>

      {/* Reviews */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle>
              <Star size={16} className="mr-1.5 inline" /> <UiText>Rating distribution {reviews ? `(avg ${reviews.avgRating.toFixed(1)})` : ""}</UiText>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(reviews?.byRating, { key: (r) => String(r.rating), label: (r) => t(`${r.rating} star${r.rating === 1 ? "" : "s"}`), value: (r) => r.count, valueLabel: (r) => String(r.count) })}
              emptyLabel="No reviews submitted yet for this range."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Moderation status</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!reviews || reviews.byStatus.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No reviews submitted yet for this range.</UiText></p>
            ) : (
              <Table className="min-w-[320px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Status</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Count</UiText></th>
                    <th className="pb-2"><UiText>Verified purchase</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {reviews.byStatus.map((s) => (
                    <tr key={s.status} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 text-fg"><UiText>{codeLabel(s.status)}</UiText></td>
                      <td className="py-2 pr-4 text-fg-muted">{s.count}</td>
                      <td className="py-2 text-fg-muted">{s.verified}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Feedback */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Contact-form feedback</UiText></h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
          {!feedback ? (
            Array.from({ length: 3 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Submissions" value={feedback.total.toLocaleString(DISPLAY_LOCALE)} icon={<MessageSquare size={18} />} />
              <StatTile label="Messages read" value={feedback.read.toLocaleString(DISPLAY_LOCALE)} icon={<MessageSquare size={18} />} />
              <StatTile label="Messages not read" value={feedback.unread.toLocaleString(DISPLAY_LOCALE)} icon={<MessageSquare size={18} />} tone={feedback.unread > 0 ? "warning" : "default"} />
            </>
          )}
        </div>
      </section>

      <Card className="flex items-start gap-3 border-info-100 bg-info-soft/60 p-4">
        <Info size={18} className="mt-0.5 shrink-0 text-info-fg" />
        <p className="text-sm text-info-fg">
          <UiText>Session recordings and heatmaps aren&apos;t shown — no pointer/scroll trace is captured, only the aggregate scroll-depth and
          click-count already surfaced under Visitor Analytics&apos; engagement summary. General on-site engagement (time on page, scroll
          depth) also lives there rather than being duplicated here.</UiText>
        </p>
      </Card>
    </div>
  );
}
