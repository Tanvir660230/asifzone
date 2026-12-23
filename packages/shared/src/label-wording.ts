import { z } from "zod";

/**
 * Label wording: what a shipping label prints in place of a product's name, set by the shop on Settings › Label names.
 * A packer or a supplier who does not read the catalogue's names gets the shop's own short words ("জ্যাকেট (ফুল হাতা)"
 * for every "Full-Sleeve Jacket"). Plain text only: a rule is "the name contains this → print that", never a pattern.
 * Orders, invoices and the storefront keep the real name; only the printed label changes.
 */

export const LABEL_WORDING_MAX_RULES = 30;

export const labelWordingRuleSchema = z.object({
  /** Part of the product name to look for, any letter case. */
  find: z.string().trim().min(1, "Type part of the product name").max(80),
  /** What the label prints instead of the whole name. */
  show: z.string().trim().min(1, "Type what the label should say").max(60),
});

export const labelWordingSchema = z.object({
  on: z.boolean(),
  rules: z.array(labelWordingRuleSchema).max(LABEL_WORDING_MAX_RULES),
});

export type LabelWordingRule = z.infer<typeof labelWordingRuleSchema>;
export type LabelWording = z.infer<typeof labelWordingSchema>;

export const NO_LABEL_WORDING: LabelWording = { on: false, rules: [] };

/** The stored value, checked again on the way out: anything unreadable means "no wording". */
export function readLabelWording(raw: unknown): LabelWording {
  const parsed = labelWordingSchema.safeParse(raw);
  return parsed.success ? parsed.data : NO_LABEL_WORDING;
}

/** The first rule whose text is in this product name (longest text first, so "Full-Sleeve Jacket" wins over "Jacket"). */
export function labelWordingRuleFor(name: string, wording: LabelWording): LabelWordingRule | null {
  if (!wording.on) return null;
  const lower = name.toLowerCase();
  let best: LabelWordingRule | null = null;
  for (const rule of wording.rules) {
    if (lower.includes(rule.find.toLowerCase()) && (!best || rule.find.length > best.find.length)) best = rule;
  }
  return best;
}

/** What the label prints for this product: the matching rule's words, else the name as it is. */
export function labelName(name: string, wording: LabelWording): string {
  return labelWordingRuleFor(name, wording)?.show ?? name;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A sentence that mentions product names (the courier note on an exchange): each rule's text becomes its words. */
export function labelText(text: string, wording: LabelWording): string {
  if (!wording.on) return text;
  const rules = [...wording.rules].sort((a, b) => b.find.length - a.find.length);
  let out = text;
  for (const rule of rules) out = out.replace(new RegExp(escapeRegExp(rule.find), "gi"), rule.show);
  return out;
}
