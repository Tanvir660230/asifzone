"use client";

import Link from "next/link";
import type { CallerCard, CallerOrderSummary } from "@clothing-brand/shared";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatPriceWhole } from "@/lib/format";
import { UiText } from "@/components/ui/ui-text";

/** The order a call is about: the one it was placed from, else the one the caller most likely means, else their newest. */
export function orderOfCall(card: CallerCard | null | undefined, orderId?: string): CallerOrderSummary | null {
  if (!card) return null;
  const all = [...card.openOrders, ...card.recentOrders];
  const wanted = orderId ?? card.reason.orderId ?? card.lastOrder?.id;
  return all.find((o) => o.id === wanted) ?? null;
}

const SHOWN = 3;

/** What the call is about, under the customer's name from the first ring until the panel is closed: the products, the
 * amount and where the order stands. */
export function CallAbout({ order }: { order: CallerOrderSummary }) {
  const more = order.items.length - SHOWN;
  return (
    <Link
      href={`/admin/orders/${order.id}`}
      className="mt-3 block shrink-0 rounded-xl bg-accent/[0.04] px-3 py-2.5 transition-colors duration-fast hover:bg-accent/[0.07]"
      data-testid="call-about"
    >
      {order.items.slice(0, SHOWN).map((line, i) => (
        <span key={i} className="block break-words text-sm font-semibold text-fg">
          {line}
        </span>
      ))}
      {more > 0 && <span className="block text-sm text-fg-muted"><UiText>and {more} more</UiText></span>}
      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
        <span className="font-medium tabular-nums text-fg">{formatPriceWhole(order.total)}</span>
        <span className="tabular-nums">{order.orderNumber}</span>
        <StatusBadge domain="order" value={order.status} short />
      </span>
    </Link>
  );
}
