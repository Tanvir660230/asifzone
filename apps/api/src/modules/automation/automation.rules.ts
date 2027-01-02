/**
 * Rules (ERP redesign 2026-12-17, docs/ERP_REDESIGN_BLUEPRINT_2026-12-17.md §6) — the pure part: what a rule may say,
 * and whether an order meets it. No database here; automation.service.ts gathers the order's facts and acts.
 *
 * A rule is "when <trigger>, if <every condition given>, then <actions>". The actions are the safe ones only: a My work
 * task, who makes the confirmation calls, a follow-up hold, a note on the order, one of the store's own tags, an SMS to the customer, a bell alert. A rule never books a
 * courier, never changes a price and never cancels (owner rules) — there is simply no such action to choose.
 */
import { z } from "zod";
import { formatMoney, RULE_TRIGGERS, ruleSubject, type RuleTriggerName } from "@clothing-brand/shared";

/** What each start is about, and which conditions and steps fit it: packages/shared/src/rule-kinds.ts.
 * STOCK_LOW: a product's size went to its low point. LEAD_LEFT: somebody left without ordering (automation-sweeps.service.ts).
 * PAID: money the customer paid the store, online or taken by staff (never the courier's cash, a return charge or store
 * balance). RETURN_ASKED: the customer asked for a return or an exchange. */
export const TRIGGERS = RULE_TRIGGERS;
export type RuleTrigger = RuleTriggerName;
/** Only these name a status. */
export const triggerNamesStatus = (t: RuleTrigger) => t === "STATUS" || t === "WAITING";

/** Statuses a STATUS rule can wait for: the ones people act on next. */
export const RULE_STATUSES = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "PARTIALLY_DELIVERED", "CANCELLED", "RETURNED"] as const;

/** Statuses a WAITING rule can watch (ERP OS W7): the ones an order should move on from — not confirmed yet, not packed
 * yet, not sent yet, not delivered yet. */
export const WAIT_STATUSES = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"] as const;
/** Every status any rule may name. */
export const ANY_RULE_STATUSES = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED", "PARTIALLY_DELIVERED", "CANCELLED", "RETURNED"] as const;
/** The longest wait a rule may watch for: two weeks. */
export const MAX_WAIT_HOURS = 336;

export interface StatusStay {
  status: string;
  from: Date;
  /** When the order moved on; null while it is still there. */
  to: Date | null;
}

/**
 * The order's stays, one per status it was in, from its status history (oldest first or not). A history row that
 * repeats the status the order is already in — a note, a rule's own follow-up hold — continues the stay instead of
 * starting a new one, so a wait is measured from when the order entered the status, and a rule that writes a note can
 * never set its own clock back. An order with no history has stayed in its current status since it was placed.
 */
export function statusStays(history: { status: string; createdAt: Date }[], order: { status: string; createdAt: Date }): StatusStay[] {
  const rows = [...history].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (!rows.length) return [{ status: order.status, from: order.createdAt, to: null }];
  const stays: StatusStay[] = [];
  for (const r of rows) {
    const last = stays[stays.length - 1];
    if (last && last.status === r.status) continue;
    if (last) last.to = r.createdAt;
    stays.push({ status: r.status, from: stays.length ? r.createdAt : new Date(Math.min(r.createdAt.getTime(), order.createdAt.getTime())), to: null });
  }
  return stays;
}

/** When each stay in `status` of at least `hours` ran out, within [from, to] — the moments a WAITING rule would act. */
export function waitsRunOut(stays: StatusStay[], status: string, hours: number, window: { from: Date; to: Date }): Date[] {
  const out: Date[] = [];
  for (const s of stays) {
    if (s.status !== status) continue;
    const at = new Date(s.from.getTime() + hours * 3_600_000);
    if (at < window.from || at > window.to) continue;
    if (s.to && s.to < at) continue;
    out.push(at);
  }
  return out;
}

export const conditionsSchema = z
  .object({
    /** Order total in major units of the store currency, inclusive. */
    minTotal: z.number().nonnegative().max(10_000_000).optional(),
    maxTotal: z.number().nonnegative().max(10_000_000).optional(),
    payment: z.array(z.enum(["COD", "PREPAID"])).min(1).max(2).optional(),
    via: z.array(z.enum(["website", "chat", "told"])).min(1).max(3).optional(),
    /** The order came from a paid ad click (website orders only). */
    fromAd: z.literal(true).optional(),
    dhaka: z.enum(["inside", "outside"]).optional(),
    customer: z.enum(["new", "repeat"]).optional(),
    /** The order's COD risk (analytics/order-risk.ts) is at least this. */
    risk: z.enum(["medium", "high"]).optional(),
    /** Pieces in the order, all items together, at least this many. */
    minPieces: z.number().int().min(2).max(10_000).optional(),
    /** The order carries this tag of the store's own (docs/OWN_TAGS.md). */
    tagId: z.string().min(1).max(40).optional(),
    /** Stock rules: none left, instead of at the product's low point. */
    soldOut: z.literal(true).optional(),
    /** Stock rules: products in this category or one under it. */
    categoryId: z.string().min(1).max(64).optional(),
    /** Stock rules: the product sold at least this many in the last 30 days. */
    minSold: z.number().int().min(1).max(100_000).optional(),
  })
  .strict()
  .refine((c) => c.minTotal === undefined || c.maxTotal === undefined || c.minTotal <= c.maxTotal, { message: "The lowest total is above the highest" });
export type RuleConditions = z.infer<typeof conditionsSchema>;

export const actionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("task"),
      title: z.string().trim().min(1).max(160),
      /** One person, else everyone with the role, else anyone. */
      assigneeId: z.string().min(1).max(64).nullable().optional(),
      role: z.enum(["OWNER", "MANAGER", "STAFF"]).nullable().optional(),
      due: z.enum(["today", "tomorrow"]).default("today"),
    })
    .strict(),
  z.object({ type: z.literal("assign_calls"), adminId: z.string().min(1).max(64) }).strict(),
  z.object({ type: z.literal("hold"), hours: z.number().int().min(1).max(72), note: z.string().trim().max(200).optional() }).strict(),
  z.object({ type: z.literal("note"), text: z.string().trim().min(1).max(300) }).strict(),
  z.object({ type: z.literal("tag"), on: z.enum(["order", "customer"]), tagId: z.string().min(1).max(40) }).strict(),
  /** To the order's phone. {customerName}, {orderNumber}, {total} and {storeName} are filled in when it is sent. */
  z.object({ type: z.literal("sms"), text: z.string().trim().min(1).max(320) }).strict(),
  z.object({ type: z.literal("alert"), title: z.string().trim().min(1).max(120) }).strict(),
]);
export type RuleAction = z.infer<typeof actionSchema>;
export const actionsSchema = z
  .array(actionSchema)
  .min(1)
  .max(5)
  .refine((list) => list.filter((a) => a.type === "sms").length <= 1, { message: "A rule can send one SMS" });

/** A rule's SMS goes out between these hours, store time; one that comes up at night waits for the morning. */
export const SMS_HOURS = [9, 21] as const;
/** The most SMS all rules together send one phone in 24 hours. The store's own order SMS don't count. */
export const SMS_PER_PHONE_PER_DAY = 2;

/** What a rule looks at, gathered once per order event. */
export interface OrderFacts {
  total: number;
  paymentMethod: string;
  via: "website" | "chat" | "told" | null;
  fromAd: boolean;
  district: string;
  /** Earlier orders from the same phone (any outcome). */
  earlierOrders: number;
  risk: "low" | "medium" | "high" | null;
  pieces: number;
  tagIds: readonly string[];
}

const RISK_RANK = { low: 0, medium: 1, high: 2 } as const;

/** Inside Dhaka = the Dhaka district, the way the courier charge reads it. */
export const insideDhaka = (district: string) => district.trim().toLowerCase() === "dhaka";

/** Every condition given must hold; an empty rule matches every order. A fact that isn't known fails its condition. */
export function ruleMatches(c: RuleConditions, f: OrderFacts): boolean {
  if (c.minTotal !== undefined && f.total < c.minTotal) return false;
  if (c.maxTotal !== undefined && f.total > c.maxTotal) return false;
  if (c.payment && !c.payment.includes(f.paymentMethod === "COD" ? "COD" : "PREPAID")) return false;
  if (c.via && (!f.via || !c.via.includes(f.via))) return false;
  if (c.fromAd && !f.fromAd) return false;
  if (c.dhaka && (!f.district.trim() || (c.dhaka === "inside") !== insideDhaka(f.district))) return false;
  if (c.customer && (c.customer === "new") !== (f.earlierOrders === 0)) return false;
  if (c.risk && (!f.risk || RISK_RANK[f.risk] < RISK_RANK[c.risk])) return false;
  if (c.minPieces !== undefined && f.pieces < c.minPieces) return false;
  if (c.tagId && !f.tagIds.includes(c.tagId)) return false;
  return true;
}

/** Whole phrases: the console looks each up in the reader's language (apps/web/lib/admin/bn.ts). */
const VIA_WORDS = { told: "from a phone or shop order", chat: "from a chat", website: "from the website" } as const;

/** The rule's "if" in words, for the list and the log: "COD, outside Dhaka, ৳3,000 or more" (BDT). */
export function describeConditions(c: RuleConditions, currency: string, tagNames?: ReadonlyMap<string, string>, categoryNames?: ReadonlyMap<string, string>, trigger: RuleTrigger = "PLACED"): string {
  const money = (n: number) => formatMoney(n, currency);
  const parts: string[] = [];
  if (c.minTotal !== undefined && c.maxTotal !== undefined) parts.push(`${money(c.minTotal)}–${money(c.maxTotal)}`);
  else if (c.minTotal !== undefined) parts.push(`${money(c.minTotal)} or more`);
  else if (c.maxTotal !== undefined) parts.push(`up to ${money(c.maxTotal)}`);
  if (c.payment?.length === 1) parts.push(c.payment[0] === "COD" ? "cash on delivery" : "paid online");
  if (c.via) parts.push(c.via.map((v) => VIA_WORDS[v]).join(" or ").replaceAll(" or from ", " or "));
  if (c.fromAd) parts.push("from an ad");
  if (c.dhaka) parts.push(c.dhaka === "inside" ? "inside Dhaka" : "outside Dhaka");
  if (c.customer) parts.push(c.customer === "new" ? "first order" : "repeat customer");
  if (c.risk) parts.push(c.risk === "high" ? "high risk" : "medium or high risk");
  if (c.minPieces !== undefined) parts.push(`${c.minPieces} pieces or more`);
  if (c.tagId) parts.push(`tagged ${tagNames?.get(c.tagId) ?? "with one of your tags"}`);
  if (c.soldOut) parts.push("sold out");
  if (c.categoryId) parts.push(`in ${categoryNames?.get(c.categoryId) ?? "a category that is gone"}`);
  if (c.minSold !== undefined) parts.push(`${c.minSold} or more sold in 30 days`);
  return parts.length ? parts.join(", ") : { ORDER: "every order", PRODUCT: "every product", LEAD: "everyone" }[ruleSubject(trigger)];
}
