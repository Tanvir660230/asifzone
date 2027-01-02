import { formatPrice } from "@/lib/format";
import { listWords } from "@/lib/ui-words";

/** A rule's saved fields in the words of the rule editor, for its change history (Settings › Rules). */
const TRIGGERS: Record<string, string> = { PLACED: "A new order", WAITING: "An order waits too long", PAID: "A customer pays", RETURN_ASKED: "A customer asks for a return", STOCK_LOW: "A product runs low", LEAD_LEFT: "Someone leaves without ordering" };
export const RULE_FIELD_LABELS: Record<string, string> = { name: "Name", enabled: "On", trigger: "When", statusTo: "Status", afterHours: "Wait", conditions: "If", actions: "Then" };

const ACTIONS: Record<string, string> = { task: "Task", assign_calls: "Who calls", hold: "Hold", note: "Note", tag: "Tag", sms: "SMS", alert: "Bell" };
const WORDS: Record<string, string> = { COD: "cash on delivery", PREPAID: "paid online", website: "the website", chat: "a chat", told: "phone or shop" };

/** One condition as the editor names it. */
function conditionText(key: string, value: unknown, tags: ReadonlyMap<string, string>): string {
  const words = (Array.isArray(value) ? value : [value]).map((v) => WORDS[String(v)] ?? String(v)).join(" or ");
  switch (key) {
    case "minTotal":
      return `total at least ${formatPrice(Number(value))}`;
    case "maxTotal":
      return `total at most ${formatPrice(Number(value))}`;
    case "payment":
      return words;
    case "via":
      return `from ${words}`;
    case "fromAd":
      return "from an ad";
    case "dhaka":
      return `${words} Dhaka`;
    case "customer":
      return value === "new" ? "first order" : "ordered before";
    case "risk":
      return value === "high" ? "high risk" : "medium or high risk";
    case "minPieces":
      return `${words} pieces or more`;
    case "tagId":
      return `tagged ${tags.get(String(value)) ?? "(tag gone)"}`;
    case "soldOut":
      return "sold out";
    case "categoryId":
      return "one category";
    case "minSold":
      return `${words} or more sold in 30 days`;
    default:
      return `${key} ${words}`;
  }
}

/** `t` puts the fixed words in the reader's language. */
export function formatRuleValue(field: string, value: unknown, tags: ReadonlyMap<string, string>, t: (phrase: string) => string = (p) => p): string {
  if (value === null || value === undefined) return field === "statusTo" || field === "afterHours" ? "—" : t("Nothing");
  if (field === "enabled") return t(value ? "On" : "Off");
  if (field === "afterHours") return t(`${String(value)} h`);
  if (field === "trigger") return t(TRIGGERS[String(value)] ?? "An order changes status");
  if (field === "actions" && Array.isArray(value)) {
    return value.map((a: Record<string, unknown>) => [t(ACTIONS[String(a.type)] ?? String(a.type)), a.title ?? a.text ?? (a.hours ? t(`${a.hours} h`) : a.tagId ? (tags.get(String(a.tagId)) ?? t("(tag gone)")) : "")].filter(Boolean).join(": ")).join(" · ") || t("Nothing");
  }
  if (field === "conditions" && typeof value === "object") {
    const parts = Object.entries(value as Record<string, unknown>).map(([k, v]) => conditionText(k, v, tags));
    return parts.length ? listWords(t, parts.join(", ")) : t("No conditions");
  }
  return String(value);
}
