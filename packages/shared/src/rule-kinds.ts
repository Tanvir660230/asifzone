/**
 * Rules (docs/RULES.md): what each start of a rule is about, and so which conditions and steps fit it. One list for the
 * API's checks and the editor, so the form never offers what the server refuses.
 */
export const RULE_TRIGGERS = ["PLACED", "STATUS", "WAITING", "PAID", "RETURN_ASKED", "STOCK_LOW", "LEAD_LEFT"] as const;
export type RuleTriggerName = (typeof RULE_TRIGGERS)[number];

/** ORDER: one order. PRODUCT: a product with sizes that just ran low. LEAD: somebody who left without ordering. */
export type RuleSubject = "ORDER" | "PRODUCT" | "LEAD";
export const ruleSubject = (trigger: RuleTriggerName): RuleSubject => (trigger === "STOCK_LOW" ? "PRODUCT" : trigger === "LEAD_LEFT" ? "LEAD" : "ORDER");

const CONDITIONS: Record<RuleSubject, readonly string[]> = {
  ORDER: ["minTotal", "maxTotal", "payment", "via", "fromAd", "dhaka", "customer", "risk", "minPieces", "tagId"],
  PRODUCT: ["soldOut", "categoryId", "minSold"],
  LEAD: ["minTotal", "maxTotal", "fromAd", "dhaka", "customer", "minPieces"],
};
const STEPS: Record<RuleSubject, readonly string[]> = {
  ORDER: ["task", "assign_calls", "hold", "note", "tag", "sms", "alert"],
  PRODUCT: ["task", "alert"],
  LEAD: ["task", "alert"],
};
export const ruleConditionFits = (trigger: RuleTriggerName, condition: string) => CONDITIONS[ruleSubject(trigger)].includes(condition);
export const ruleStepFits = (trigger: RuleTriggerName, step: string) => STEPS[ruleSubject(trigger)].includes(step);

/** The conditions that still fit after the rule's start changed. */
export function fittingConditions<T extends object>(trigger: RuleTriggerName, conditions: T): T {
  return Object.fromEntries(Object.entries(conditions).filter(([k]) => ruleConditionFits(trigger, k))) as T;
}
