"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { MetricCard, MetricCardSkeleton } from "@/components/admin/metric-card";
import { getStockGlance, smartKeys } from "@/lib/api/stock-smart";
import { formatCount, formatPriceWhole } from "@/lib/format";
import { UiText } from "@/components/ui/ui-text";

/** Home's stock line (owner 2026-12-25): how many pieces, what they are worth, and how many are out with the courier. */
export function StockLine() {
  const q = useQuery({ queryKey: smartKeys.glance(1), queryFn: () => getStockGlance(1) });
  const g = q.data;
  // Home stays quiet when it can't be read, and in a shop that keeps no stock
  if (q.isError || (g && g.owned.pieces === 0 && g.pieces.owed === 0)) return null;
  return (
    <section aria-label="Stock" data-testid="home-stock">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="ui-heading"><UiText>Stock</UiText></h2>
        <Link href="/admin/stock" className="ui-hit flex shrink-0 items-center gap-0.5 text-sm font-medium text-accent hover:underline"><UiText>All stock</UiText> <ArrowUpRight size={13} aria-hidden /></Link>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!g ? [0, 1, 2, 3].map((k) => <MetricCardSkeleton key={k} />) : (
          <>
            <MetricCard label="In stock now" value={`${formatCount(g.pieces.onShelf)} pcs`} detail={g.pieces.owed > 0 ? `${formatCount(g.pieces.freeToSell)} free · ${formatCount(g.pieces.owed)} short` : `${formatCount(g.pieces.freeToSell)} free to sell`} tone={g.pieces.owed > 0 ? "attention" : "default"} href="/admin/stock" />
            {g.worth && <MetricCard label="Worth at cost" value={formatPriceWhole(g.worth.cost)} detail={`Sells for ${formatPriceWhole(g.worth.sells)}`} href="/admin/stock?sort=value_desc" />}
            <MetricCard label="Lasts about" value={g.pace.daysLeft === null ? "—" : `${formatCount(g.pace.daysLeft)} ${g.pace.daysLeft === 1 ? "day" : "days"}`} detail={g.pace.perDay > 0 ? `Selling ${g.pace.perDay} a day` : "Nothing sold in 30 days"} href="/admin/stock?sort=days_asc" />
            <MetricCard label="Out of the shop" value={`${formatCount(g.places.courier.pieces + g.places.comingBack.pieces)} pcs`} detail={`${formatCount(g.places.comingBack.pieces)} of them coming back`} href="/admin/orders?f.status=SHIPPED" />
          </>
        )}
      </div>
    </section>
  );
}
