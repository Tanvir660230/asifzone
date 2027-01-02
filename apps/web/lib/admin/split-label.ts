import { ORDER_HEARD_FROM_LABELS, type MetricGrouping } from "@clothing-brand/shared";
import { paymentMethodLabel } from "@/components/admin/orders/order-filters";

/** Rows that stand for "nothing there", whatever the figures are split by. */
const NOTHING: Record<string, string> = { not_recorded: "Not recorded", unattributed: "Product not known", uncategorized: "No category", unbranded: "No brand", guest: "Guest" };

/** The name of one row of figures split by something (Reports › Custom, a figure's breakdown). The server sends a code for a
 * payment method or where the customer heard of the shop; those, the days and the empty rows go through `t`, a name stays. */
export function splitLabel(t: (phrase: string) => string, grouping: MetricGrouping, group: { key: string; label: string }): string {
  const nothing = NOTHING[group.key];
  if (nothing) return t(nothing);
  if (grouping === "payment_method") return t(paymentMethodLabel(group.key));
  if (grouping === "source") return t((ORDER_HEARD_FROM_LABELS as Record<string, string>)[group.key] ?? group.label);
  return grouping === "weekday" ? t(group.label) : group.label;
}
