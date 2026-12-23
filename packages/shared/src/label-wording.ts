import { z } from "zod";

/**
 * Label wording: what a shipping label prints in place of a product's name or colour, set by the shop on Settings ›
 * Label names and picked per print on the print page (the label prints the shop's names unless the person picks it).
 * A packer or a supplier who does not read the catalogue's names gets the shop's own short words ("জ্যাকেট (ফুল হাতা)"
 * for every "Full-Sleeve Jacket"). Plain text only: a rule is "the name contains this → print that", never a pattern.
 * Orders, invoices and the storefront keep the real name; only the printed label changes.
 */

export const LABEL_WORDING_MAX_RULES = 30;

export const LABEL_WORDING_PARTS = ["name", "colour"] as const;
export type LabelWordingPart = (typeof LABEL_WORDING_PARTS)[number];
/** What the print page calls this choice when the shop has not named it. */
export const LABEL_WORDING_DEFAULT_TITLE = "Your words";

export const labelWordingRuleSchema = z.object({
  /** Which part of the item line the rule rewords: the product's name (the default) or its colour. */
  part: z.enum(LABEL_WORDING_PARTS).default("name"),
  /** Part of the product name (or colour) to look for, any letter case. */
  find: z.string().trim().min(1, "Type part of the name").max(80),
  /** What the label prints instead of the whole name. */
  show: z.string().trim().min(1, "Type what the label should say").max(60),
});

export const labelWordingSchema = z.object({
  /** Offered on the print page. A label still prints the shop's names until the person printing picks this. */
  on: z.boolean(),
  /** What the print page calls this choice, e.g. "বাংলা". */
  title: z.string().trim().max(20).optional(),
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

/** The rule of this part whose text is in the value (longest text first, so "Full-Sleeve Jacket" wins over "Jacket"). */
export function labelWordingRuleFor(value: string, wording: LabelWording, part: LabelWordingPart = "name"): LabelWordingRule | null {
  if (!wording.on) return null;
  const lower = value.toLowerCase();
  let best: LabelWordingRule | null = null;
  for (const rule of wording.rules) {
    if (rule.part === part && lower.includes(rule.find.toLowerCase()) && (!best || rule.find.length > best.find.length)) best = rule;
  }
  return best;
}

/** What the print page calls this choice. */
export function labelWordingTitle(wording: LabelWording): string {
  return wording.title?.trim() || LABEL_WORDING_DEFAULT_TITLE;
}

/** What the label prints for this product: the matching rule's words, else the name as it is. */
export function labelName(name: string, wording: LabelWording): string {
  return labelWordingRuleFor(name, wording, "name")?.show ?? name;
}

/** What the label prints for this colour: the matching colour rule's words, else the colour as it is. */
export function labelColour(colour: string, wording: LabelWording): string {
  return labelWordingRuleFor(colour, wording, "colour")?.show ?? colour;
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
