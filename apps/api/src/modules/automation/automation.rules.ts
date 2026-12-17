/**
 * Rules (ERP redesign 2026-12-17, docs/ERP_REDESIGN_BLUEPRINT_2026-12-17.md §6) — the pure part: what a rule may say,
 * and whether an order meets it. No database here; automation.service.ts gathers the order's facts and acts.
 *
 * A rule is "when <trigger>, if <every condition given>, then <actions>". The actions are the safe ones only: a My work
 * task, who makes the confirmation calls, a follow-up hold, a note on the order, a bell alert. A rule never books a
 * courier, never changes a price and never cancels (owner rules) — there is simply no such action to choose.
 */
import { z } from "zod";
import { formatMoney } from "@clothing-brand/shared";

export const TRIGGERS = ["PLACED", "STATUS"] as const;
export type RuleTrigger = (typeof TRIGGERS)[number];

/** Statuses a STATUS rule can wait for: the ones people act on next. */
export const RULE_STATUSES = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "PARTIALLY_DELIVERED", "CANCELLED", "RETURNED"] as const;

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
  z.object({ type: z.literal("alert"), title: z.string().trim().min(1).max(120) }).strict(),
]);
export type RuleAction = z.infer<typeof actionSchema>;
export const actionsSchema = z.array(actionSchema).min(1).max(5);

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
  if (c.dhaka && (c.dhaka === "inside") !== insideDhaka(f.district)) return false;
  if (c.customer && (c.customer === "new") !== (f.earlierOrders === 0)) return false;
  if (c.risk && (!f.risk || RISK_RANK[f.risk] < RISK_RANK[c.risk])) return false;
  return true;
}



/** The rule's "if" in words, for the list and the log: "COD, outside Dhaka, ৳3,000 or more" (BDT). */
export function describeConditions(c: RuleConditions, currency: string): string {
  const money = (n: number) => formatMoney(n, currency);
  const parts: string[] = [];
  if (c.minTotal !== undefined && c.maxTotal !== undefined) parts.push(`${money(c.minTotal)}–${money(c.maxTotal)}`);
  else if (c.minTotal !== undefined) parts.push(`${money(c.minTotal)} or more`);
  else if (c.maxTotal !== undefined) parts.push(`up to ${money(c.maxTotal)}`);
  if (c.payment?.length === 1) parts.push(c.payment[0] === "COD" ? "cash on delivery" : "paid online");
  if (c.via) parts.push(`from ${c.via.map((v) => (v === "told" ? "a phone or shop order" : v === "chat" ? "a chat" : "the website")).join(" or ")}`);
  if (c.fromAd) parts.push("from an ad");
  if (c.dhaka) parts.push(c.dhaka === "inside" ? "inside Dhaka" : "outside Dhaka");
  if (c.customer) parts.push(c.customer === "new" ? "first order" : "repeat customer");
  if (c.risk) parts.push(c.risk === "high" ? "high risk" : "medium or high risk");
  return parts.length ? parts.join(", ") : "every order";
}
