import type { SettingsOverview, StoreSettings } from "@clothing-brand/shared";
import { SECTIONS, type SettingsSection } from "@/components/admin/settings/settings-context";
import { formatSettingValue, settingLabel, settingPane, SETTING_FIELDS } from "./settings-fields";

/** The settings pages that hold rules, in the order All rules lists them. Names, texts and pictures are not rules. */
export const RULE_PANES = ["operations", "neworder", "statuses", "shipping", "papers", "labels"] as const;
/** Old copies kept by the delivery zones (the zones decide), a picture and a text. */
const NOT_RULES = new Set(["shippingFeeDhaka", "shippingFeeOutsideDhaka", "paymentMethodsImageUrl", "labelTagline"]);
/** Changed on its own page only: online payment needs its keys first, and putting label names back would empty a list someone typed. */
const OWN_PAGE_ONLY = new Set(["onlinePaymentEnabled", "epsPaymentEnabled", "labelWording"]);

export interface RuleRow {
  field: string;
  label: string;
  pane: string;
  href: string;
  now: string;
  original: string;
  changed: boolean;
  canPutBack: boolean;
}

/** Same setting, whatever form it came in: money arrives as text ("60"), its original as a number. */
function sameValue(a: unknown, b: unknown): boolean {
  if (typeof b === "number") return a !== null && a !== undefined && Number(a) === b;
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function inWords(field: string, value: unknown, t: (phrase: string) => string): string {
  return formatSettingValue(field, value, (p) => t(p === "Empty" ? "Not set" : p));
}

function ruleHref(field: string, pane: string): string {
  const section = (Object.keys(SECTIONS) as SettingsSection[]).find((s) => (SECTIONS[s] as readonly string[]).includes(field));
  return `/admin/settings?pane=${pane}${section ? `#settings-section-${section}` : ""}`;
}

/** Every rule with its value now beside what it started as, in the order of the settings pages. */
export function ruleRows(settings: StoreSettings, originals: SettingsOverview["originals"], t: (phrase: string) => string = (p) => p): RuleRow[] {
  const values = settings as unknown as Record<string, unknown>;
  return RULE_PANES.flatMap((pane) =>
    SETTING_FIELDS.filter((f) => settingPane(f) === pane && !NOT_RULES.has(f) && f in originals).map((field) => {
      const changed = !sameValue(values[field], originals[field]);
      return {
        field,
        label: t(settingLabel(field)),
        pane,
        href: ruleHref(field, pane),
        now: inWords(field, values[field], t),
        original: inWords(field, originals[field], t),
        changed,
        canPutBack: changed && !OWN_PAGE_ONLY.has(field),
      };
    }),
  );
}

/** Rules kept as lists on their own page: who changed each last, and where it is. */
export const RULE_PLACES: ReadonlyArray<{ scope: string; label: string; hint: string; href: string }> = [
  { scope: "automation-rules", label: "Rules", hint: "What happens by itself when an order comes, moves or is paid", href: "/admin/settings/rules" },
  { scope: "shipping-zones", label: "Delivery zones", hint: "Delivery charges and free-delivery limits", href: "/admin/settings/delivery-zones" },
  { scope: "approval-policy", label: "Price approvals", hint: "How big a discount staff can give without asking", href: "/admin/orders/price-approvals" },
  { scope: "reason-lists", label: "Reasons", hint: "What staff pick when they cancel, schedule or change a price", href: "/admin/settings?pane=reasons" },
  { scope: "own-tags", label: "Tags", hint: "Your own tags for orders and customers", href: "/admin/settings?pane=tags" },
  { scope: "own-fields", label: "Your fields", hint: "Your own things to note on orders and customers", href: "/admin/settings?pane=fields" },
  { scope: "sms-settings", label: "SMS messages", hint: "What customers get at each step", href: "/admin/sms-notifications" },
];
