import { z } from "zod";

/**
 * How a store wants New order to look (docs/NEW_ORDER_FORM.md): Settings › New order form. What an order can't do without
 * (phone, name, address, items) is always there; the rest can be hidden, kept behind a button, shown, or required.
 */
export const NEW_ORDER_PART_STATES = ["hide", "button", "show", "must"] as const;
export type NewOrderPartState = (typeof NEW_ORDER_PART_STATES)[number];

/** Each optional part and what it can be set to. Only what a customer can always answer can be required. */
export const NEW_ORDER_PART_CHOICES = {
  email: ["hide", "button", "show", "must"],
  heardFrom: ["hide", "button", "show", "must"],
  notes: ["hide", "button", "show", "must"],
  coupon: ["hide", "button", "show"],
  price: ["hide", "show"],
  shop: ["hide", "show"],
  paid: ["hide", "show"],
} as const satisfies Record<string, readonly NewOrderPartState[]>;
export type NewOrderPart = keyof typeof NEW_ORDER_PART_CHOICES;
export const NEW_ORDER_PARTS = Object.keys(NEW_ORDER_PART_CHOICES) as NewOrderPart[];

/** The form's cards, top to bottom. `own` is the store's own fields, empty in a store that asks for none. */
export const NEW_ORDER_CARDS = ["customer", "address", "own", "items"] as const;
export type NewOrderCard = (typeof NEW_ORDER_CARDS)[number];

export interface NewOrderForm {
  parts: Record<NewOrderPart, NewOrderPartState>;
  cards: NewOrderCard[];
}
export const NEW_ORDER_DEFAULTS: NewOrderForm = {
  parts: { email: "button", heardFrom: "show", notes: "button", coupon: "button", price: "show", shop: "show", paid: "show" },
  cards: [...NEW_ORDER_CARDS],
};

const partsSchema = z
  .object({
    email: z.enum(NEW_ORDER_PART_CHOICES.email),
    heardFrom: z.enum(NEW_ORDER_PART_CHOICES.heardFrom),
    notes: z.enum(NEW_ORDER_PART_CHOICES.notes),
    coupon: z.enum(NEW_ORDER_PART_CHOICES.coupon),
    price: z.enum(NEW_ORDER_PART_CHOICES.price),
    shop: z.enum(NEW_ORDER_PART_CHOICES.shop),
    paid: z.enum(NEW_ORDER_PART_CHOICES.paid),
  })
  .partial();
/** What is stored: only what differs from the built-in form. */
export const newOrderFormSchema = z
  .object({
    parts: partsSchema,
    cards: z.array(z.enum(NEW_ORDER_CARDS)).length(NEW_ORDER_CARDS.length).refine((c) => new Set(c).size === c.length, "Each card once"),
  })
  .partial();
export type NewOrderFormInput = z.infer<typeof newOrderFormSchema>;

/** The form as it should look: what the store saved over the built-in one. Anything unreadable falls back to the built-in form. */
export function readNewOrderForm(raw: unknown): NewOrderForm {
  const parsed = newOrderFormSchema.safeParse(raw ?? {});
  const saved: NewOrderFormInput = parsed.success ? parsed.data : {};
  return { parts: { ...NEW_ORDER_DEFAULTS.parts, ...saved.parts }, cards: saved.cards ?? [...NEW_ORDER_CARDS] };
}

/** Only what differs from the built-in form, to store; null when nothing does. */
export function changedNewOrderForm(form: NewOrderForm): NewOrderFormInput | null {
  const parts = NEW_ORDER_PARTS.filter((p) => form.parts[p] !== NEW_ORDER_DEFAULTS.parts[p]);
  const moved = form.cards.some((c, i) => c !== NEW_ORDER_CARDS[i]);
  if (!parts.length && !moved) return null;
  return {
    ...(parts.length ? { parts: Object.fromEntries(parts.map((p) => [p, form.parts[p]])) as NewOrderFormInput["parts"] } : {}),
    ...(moved ? { cards: form.cards } : {}),
  };
}

/** The required parts an order is still without, in the order they are asked. */
export function missingNewOrderParts(form: NewOrderForm, order: { customerEmail?: string | null; heardFrom?: string | null; notes?: string | null }): NewOrderPart[] {
  const filled: Partial<Record<NewOrderPart, string | null | undefined>> = { email: order.customerEmail, heardFrom: order.heardFrom, notes: order.notes };
  return NEW_ORDER_PARTS.filter((p) => form.parts[p] === "must" && !filled[p]?.trim());
}
/** What a required part is called when it is missing. */
export const NEW_ORDER_PART_ASKED: Partial<Record<NewOrderPart, string>> = { email: "Email", heardFrom: "Where did they see us?", notes: "Order notes" };
