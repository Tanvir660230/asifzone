"use client";

import type { CallerCard, CallerOrderSummary } from "@clothing-brand/shared";
import { CallOrderView } from "./call-order-view";

/** The order a call is about: the one it was placed from, else the one the caller most likely means, else their newest. */
export function orderOfCall(card: CallerCard | null | undefined, orderId?: string): CallerOrderSummary | null {
  if (!card) return null;
  const all = [...card.openOrders, ...card.recentOrders];
  const wanted = orderId ?? card.reason.orderId ?? card.lastOrder?.id;
  return all.find((o) => o.id === wanted) ?? null;
}

/** What the call is about, under the customer's name from the first ring until the panel is closed. */
export function CallAbout({ order }: { order: CallerOrderSummary }) {
  return <CallOrderView order={order} />;
}
