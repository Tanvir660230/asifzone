import type { CallerCard } from "@clothing-brand/shared";

/** The order a caller is most likely ringing about: the one waiting for its confirmation call (the card's reason), else
 * their only open order. None when it could be several — staff pick from the card. */
export function callerOrderToOpen(card: Pick<CallerCard, "reason" | "openOrders"> | null | undefined): string | null {
  if (!card) return null;
  if (card.reason.orderId && card.openOrders.some((o) => o.id === card.reason.orderId)) return card.reason.orderId;
  return card.openOrders.length === 1 ? card.openOrders[0]!.id : null;
}
