import { z } from "zod";

/**
 * Admin feature flags (P1.10, ERP OS W3). The typed catalog of switchable admin features.
 *
 * Two layers decide whether a flag is on:
 *  1. the installation default: `defaultEnabled`, changed per installation by `ADMIN_FEATURES` (runtime config; a comma
 *     list where `id` switches a flag on and `-id` switches a default-on flag off);
 *  2. the owner's choice in Settings (`StoreSetting.featureOverrides`, owner-switchable flags only), which wins.
 * A flag whose `requires` flag is off is off too. Turning a feature off hides it and refuses its API; it never deletes
 * anything the feature made (charter: disabling must never destroy history).
 */
/** Where a switch is listed in Settings › Admin features. */
export const FEATURE_GROUPS = ["Marketing", "Buying", "Money", "Tools"] as const;
export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

export const FEATURE_FLAGS = {
  "ai-assistant": {
    group: "Tools",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "AI assistant",
    description: "The AI assistant page. It answers questions about the store and can propose changes for you to approve. Each answer is billed AI use.",
    requires: [],
  },
  "coupons": {
    group: "Marketing",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Coupons",
    description: "Discount codes. Codes already made keep working on the website. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "flash-sales": {
    group: "Marketing",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Flash sales",
    description: "Timed price drops on chosen products. A sale already running keeps running. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "bundles": {
    group: "Marketing",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Bundles",
    description: "Buy-together offers on product pages. Offers already made keep working. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "banners": {
    group: "Marketing",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Banners",
    description: "Banner pictures on the website. Banners already up stay up. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "sms-campaigns": {
    group: "Marketing",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "SMS campaigns",
    description: "Bulk SMS to customer lists. Order SMS (confirmed, shipped) are not affected. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "purchase-orders": {
    group: "Buying",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Purchase orders, landed costs & supplier returns",
    description: "Formal buying: orders to suppliers before goods arrive, extra costs spread on received goods, goods sent back. Goods in and supplier bills are not affected. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "fixed-assets": {
    group: "Money",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Fixed assets",
    description: "Machines, furniture and other things kept for years, with depreciation. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "budgets": {
    group: "Money",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Budgets & cash forecast plans",
    description: "Monthly budget plans. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "loans": {
    group: "Money",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Loans",
    description: "Money borrowed or lent, with repayments. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "payroll": {
    group: "Money",
    defaultEnabled: true,
    ownerSwitchable: true,
    label: "Payroll",
    description: "Staff salaries and payslips. Owner and partner money is not affected. Turn it off to hide it from the menu and stop new changes; what was made stays.",
    requires: [],
  },
  "messages-inbox": {
    group: "Tools",
    defaultEnabled: false,
    ownerSwitchable: false,
    label: "Messages inbox (future)",
    description: "Unified customer messages inbox (future module).",
    requires: [],
  },
  "finance-ledger": {
    group: "Money",
    defaultEnabled: false,
    ownerSwitchable: false,
    label: "Finance ledger (future)",
    description: "Finance ledger and payouts beyond payments (future module).",
    requires: [],
  },
} as const satisfies Record<string, { group: FeatureGroup; defaultEnabled: boolean; ownerSwitchable: boolean; label: string; description: string; requires: readonly string[] }>;

export type FeatureFlag = keyof typeof FEATURE_FLAGS;
export const FEATURE_FLAG_IDS = Object.keys(FEATURE_FLAGS) as FeatureFlag[];
export const OWNER_SWITCHABLE_FLAGS = FEATURE_FLAG_IDS.filter((f) => FEATURE_FLAGS[f].ownerSwitchable);

export function isFeatureFlag(value: string): value is FeatureFlag {
  return Object.prototype.hasOwnProperty.call(FEATURE_FLAGS, value);
}

/** The owner's choices: owner-switchable flag → on/off. Absent = the installation default. */
export type FeatureOverrides = Partial<Record<FeatureFlag, boolean>>;
export const featureOverridesSchema = z
  .record(z.string(), z.boolean())
  .refine((o) => Object.keys(o).every((k) => isFeatureFlag(k) && FEATURE_FLAGS[k].ownerSwitchable), { message: "Unknown or fixed feature" });

/** The installation defaults for a raw `ADMIN_FEATURES` value. Pure, so tests and the server can call it with any string. */
export function parseFeatureFlags(raw: string): ReadonlySet<FeatureFlag> {
  const enabled = new Set<FeatureFlag>(FEATURE_FLAG_IDS.filter((f) => FEATURE_FLAGS[f].defaultEnabled));
  for (const token of raw.split(",").map((t) => t.trim()).filter(Boolean)) {
    const off = token.startsWith("-");
    const id = off ? token.slice(1) : token;
    if (!isFeatureFlag(id)) continue;
    if (off) enabled.delete(id);
    else enabled.add(id);
  }
  return enabled;
}

/** Installation defaults, then the owner's choices (switchable flags only), then requirements. */
export function resolveFeatureFlags(raw: string, overrides: unknown): ReadonlySet<FeatureFlag> {
  const enabled = new Set(parseFeatureFlags(raw));
  const parsed = overrides && typeof overrides === "object" ? (overrides as Record<string, unknown>) : {};
  for (const [id, on] of Object.entries(parsed)) {
    if (!isFeatureFlag(id) || !FEATURE_FLAGS[id].ownerSwitchable || typeof on !== "boolean") continue;
    if (on) enabled.add(id);
    else enabled.delete(id);
  }
  // A flag needs every flag it requires; repeat until nothing changes (chains).
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of [...enabled]) {
      if ((FEATURE_FLAGS[id].requires as readonly string[]).some((r) => !enabled.has(r as FeatureFlag))) {
        enabled.delete(id);
        changed = true;
      }
    }
  }
  return enabled;
}
