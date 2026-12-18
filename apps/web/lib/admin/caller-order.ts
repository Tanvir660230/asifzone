import { addDays, businessDate, businessDayStartUtc, type CallerCard, type CallerOrderSummary } from "@clothing-brand/shared";

/** The order a caller is most likely ringing about: the one waiting for its confirmation call (the card's reason), else
 * their only open order. None when it could be several — staff pick from the card. */
export function callerOrderToOpen(card: Pick<CallerCard, "reason" | "openOrders"> | null | undefined): string | null {
  if (!card) return null;
  if (card.reason.orderId && card.openOrders.some((o) => o.id === card.reason.orderId)) return card.reason.orderId;
  return card.openOrders.length === 1 ? card.openOrders[0]!.id : null;
}

/** After a call that got through: the order whose confirmation it settles — the order it was placed from, else the
 * caller's order as the drawer would open it — while that order still waits for its confirmation (PENDING). */
export function orderToConfirmAfterCall(
  card: Pick<CallerCard, "reason" | "openOrders"> | null | undefined,
  callOrderId?: string,
): CallerOrderSummary | null {
  if (!card) return null;
  const id = callOrderId ?? callerOrderToOpen(card);
  const order = id ? card.openOrders.find((o) => o.id === id) : undefined;
  return order && order.status === "PENDING" ? order : null;
}

/** Calling hours, store time (docs/INCOMPLETE_ORDERS.md uses the same window). */
const FIRST_HOUR = 10;
const LAST_HOUR = 21;
const HOUR = 3_600_000;

/** "Call back later" in one tap: the next sensible moments inside calling hours — never a time after 21:00. */
export function callBackChoices(now: Date, timeZone: string): Array<{ label: string; at: Date }> {
  const today = businessDate(now, timeZone);
  const dayStart = businessDayStartUtc(today, timeZone).getTime();
  const hourNow = (now.getTime() - dayStart) / HOUR;
  const tomorrow = { label: `Tomorrow ${FIRST_HOUR}:00`, at: new Date(businessDayStartUtc(addDays(today, 1), timeZone).getTime() + FIRST_HOUR * HOUR) };
  if (hourNow < FIRST_HOUR) return [{ label: `Today ${FIRST_HOUR}:00`, at: new Date(dayStart + FIRST_HOUR * HOUR) }, tomorrow];
  const later = [1, 3]
    .filter((h) => hourNow + h <= LAST_HOUR)
    .map((h) => ({ label: `In ${h} hour${h === 1 ? "" : "s"}`, at: new Date(now.getTime() + h * HOUR) }));
  return [...later, tomorrow];
}
