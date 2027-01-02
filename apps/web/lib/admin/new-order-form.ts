import { NEW_ORDER_PARTS, newOrderFormSchema, type NewOrderCard, type NewOrderPart, type NewOrderPartState } from "@clothing-brand/shared";

/** What Settings › New order form and its history call each part, state and card (docs/NEW_ORDER_FORM.md). */
export const NEW_ORDER_PART_NAMES: Record<NewOrderPart, { label: string; hint?: string }> = {
  email: { label: "Email" },
  heardFrom: { label: "Where did they see us?", hint: "Shows which ads bring phone and chat orders. Hidden, those orders have no ad source." },
  notes: { label: "Order notes" },
  coupon: { label: "Coupon" },
  price: { label: "Agreed price and free delivery", hint: "Only for people allowed to change prices." },
  shop: { label: "Sold in the shop", hint: "For a sale paid in cash and handed over at the counter." },
  paid: { label: "Already paid", hint: "For money received before the parcel goes." },
};
export const NEW_ORDER_STATE_NAMES: Record<NewOrderPartState, string> = { hide: "Hidden", button: "Behind a button", show: "Shown", must: "Required" };
export const NEW_ORDER_CARD_NAMES: Record<NewOrderCard, string> = { customer: "Customer", address: "Delivery address", own: "Your fields", items: "Items" };

/** The saved form in words, for the settings history. */
export function newOrderFormWords(value: unknown, t: (phrase: string) => string = (p) => p): string {
  const saved = newOrderFormSchema.safeParse(value);
  if (!saved.success) return t("Empty");
  const parts = NEW_ORDER_PARTS.flatMap((p) => (saved.data.parts?.[p] ? [`${t(NEW_ORDER_PART_NAMES[p].label)}: ${t(NEW_ORDER_STATE_NAMES[saved.data.parts[p]!]).toLowerCase()}`] : []));
  const order = saved.data.cards ? [`${t("order:")} ${saved.data.cards.map((c) => t(NEW_ORDER_CARD_NAMES[c])).join(", ")}`] : [];
  return [...parts, ...order].join("; ") || t("Built-in form");
}
