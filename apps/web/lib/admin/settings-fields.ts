import { FEATURE_FLAGS, PAPER_KINDS, paperDesignSchema, type FeatureFlag } from "@clothing-brand/shared";
import { newOrderFormWords } from "@/lib/admin/new-order-form";
import { statusNamesInWords } from "@/lib/admin/status-names";
import { PAPER_NAMES, PAPER_PARTS } from "@/lib/admin/papers";
import { formatPrice } from "@/lib/format";

/**
 * How Settings › Change history names a stored setting and shows its value. One entry per field the store settings save
 * can change; a field missing here still shows, under its raw name, so a new setting never disappears from the history.
 */
type Kind = "text" | "bool" | "money" | "number" | "days" | "hours" | "minutes" | "percent" | "image" | "features" | "papers" | "neworder" | "statuses" | "set";

const FIELDS: Record<string, { label: string; pane: string; kind?: Kind; words?: Record<string, string> }> = {
  storeName: { label: "Store name", pane: "branding" },
  tagline: { label: "Tagline", pane: "branding" },
  currency: { label: "Currency", pane: "branding" },
  logoUrl: { label: "Logo", pane: "branding", kind: "image" },
  logoOnDarkUrl: { label: "Logo on dark", pane: "branding", kind: "image" },
  faviconUrl: { label: "Favicon", pane: "branding", kind: "image" },
  ogImageUrl: { label: "Link preview image", pane: "branding", kind: "image" },
  seoTitle: { label: "Search title", pane: "branding" },
  seoDescription: { label: "Search description", pane: "branding" },
  googleSiteVerification: { label: "Google verification", pane: "branding" },
  newsletterHeading: { label: "Newsletter heading", pane: "branding" },
  newsletterText: { label: "Newsletter text", pane: "branding" },
  timezone: { label: "Time zone", pane: "branding" },
  paperDesign: { label: "Printed papers", pane: "papers", kind: "papers" },
  labelTagline: { label: "Line beside the logo on stickers", pane: "labels" },
  labelWording: { label: "Label names", pane: "labels", kind: "set" },
  newOrderForm: { label: "New order form", pane: "neworder", kind: "neworder" },
  orderStatusWords: { label: "Status names", pane: "statuses", kind: "statuses" },
  contactEmail: { label: "Contact email", pane: "contact" },
  contactPhone: { label: "Contact phone", pane: "contact" },
  whatsappLabel: { label: "WhatsApp button text", pane: "contact" },
  whatsappMessage: { label: "WhatsApp first message", pane: "contact" },
  callEnabled: { label: "Call button", pane: "contact", kind: "bool" },
  callLabel: { label: "Call button text", pane: "contact" },
  liveChatEnabled: { label: "Live chat", pane: "contact", kind: "bool" },
  liveChatLabel: { label: "Live chat text", pane: "contact" },
  tawkPropertyId: { label: "Tawk property id", pane: "contact" },
  tawkWidgetId: { label: "Tawk widget id", pane: "contact" },
  legalName: { label: "Legal name", pane: "contact" },
  legalJurisdiction: { label: "Registered in", pane: "contact" },
  addressLine: { label: "Address", pane: "contact" },
  addressCity: { label: "City", pane: "contact" },
  addressRegion: { label: "Region", pane: "contact" },
  addressPostalCode: { label: "Postcode", pane: "contact" },
  addressCountry: { label: "Country", pane: "contact" },
  supportHours: { label: "Support hours", pane: "contact" },
  returnWindowDays: { label: "Return window", pane: "operations", kind: "days" },
  exchangeDaysCustomer: { label: "Exchange accepted for, customer's reason", pane: "operations", kind: "days" },
  exchangeDaysOurs: { label: "Exchange accepted for, our fault", pane: "operations", kind: "days" },
  returnPolicyKind: { label: "Return or exchange", pane: "operations", words: { RETURN: "Returns", EXCHANGE: "Exchange only" } },
  returnConditions: { label: "Return conditions", pane: "operations" },
  handlingDaysMin: { label: "Handling time, shortest", pane: "operations", kind: "days" },
  handlingDaysMax: { label: "Handling time, longest", pane: "operations", kind: "days" },
  confirmationMaxUnreached: { label: "Unanswered calls before escalating", pane: "operations", kind: "number" },
  confirmationEscalateHours: { label: "Escalate unconfirmed after", pane: "operations", kind: "hours" },
  confirmationRetryMinutes: { label: "Call again after", pane: "operations", kind: "minutes" },
  confirmationLinkWaitMinutes: { label: "Wait for the confirm link", pane: "operations", kind: "minutes" },
  confirmationFreshMinutes: { label: "Call new orders first for", pane: "operations", kind: "minutes" },
  confirmationNextDayHour: { label: "Next-day calls start at (hour)", pane: "operations", kind: "number" },
  confirmationCancelUnreached: { label: "Cancel orders nobody answers for", pane: "operations", kind: "bool" },
  defaultProductSort: { label: "Product order on the website", pane: "operations", words: { newest: "Newest first", best_selling: "Best selling first" } },
  shippedSmsTrigger: { label: "Shipped SMS goes at", pane: "operations", words: { BOOKING: "Booking", HANDOVER: "Handover to the courier" } },
  parcelCheckDays: { label: "Call about a parcel after", pane: "operations", kind: "days" },
  stuckInTransitDays: { label: "Stuck in transit after", pane: "operations", kind: "days" },
  codPendingHours: { label: "Warn: cash on delivery not confirmed after", pane: "operations", kind: "hours" },
  duplicateOrderHours: { label: "Warn: duplicate orders within", pane: "operations", kind: "hours" },
  courierUnpaidDays: { label: "Warn: courier hasn't paid after", pane: "operations", kind: "days" },
  exchangeItemBackDays: { label: "Warn: exchanged item not back after", pane: "operations", kind: "days" },
  reorderWithinDays: { label: "Show reorders ahead by", pane: "operations", kind: "days" },
  runOutDays: { label: "Warn: stock runs out within", pane: "operations", kind: "days" },
  billUnitsCheck: { label: "Ask for the units on the bill", pane: "operations", words: { SEVERAL: "For several items", ALWAYS: "Always", OFF: "Optional" } },
  returnNotBackDays: { label: "Return overdue after", pane: "operations", kind: "days" },
  productionEnabled: { label: "Production", pane: "operations", kind: "bool" },
  featureOverrides: { label: "Admin features", pane: "operations", kind: "features" },
  courierReturnFeeDhaka: { label: "Courier return fee, Dhaka", pane: "operations", kind: "money" },
  courierReturnFeeOutsideDhaka: { label: "Courier return fee, outside Dhaka", pane: "operations", kind: "money" },
  shippingFeeDhaka: { label: "Delivery fee, Dhaka", pane: "shipping", kind: "money" },
  shippingFeeOutsideDhaka: { label: "Delivery fee, outside Dhaka", pane: "shipping", kind: "money" },
  codEnabled: { label: "Cash on delivery", pane: "shipping", kind: "bool" },
  onlinePaymentEnabled: { label: "Online payment", pane: "shipping", kind: "bool" },
  epsPaymentEnabled: { label: "EPS payment", pane: "shipping", kind: "bool" },
  taxEnabled: { label: "VAT", pane: "shipping", kind: "bool" },
  defaultTaxRate: { label: "VAT rate", pane: "shipping", kind: "percent" },
  shippingTaxable: { label: "VAT on delivery", pane: "shipping", kind: "bool" },
  rewardPointsPerCurrency: { label: "Reward points per taka", pane: "shipping", kind: "number" },
  paymentMethodsImageUrl: { label: "Payment logos image", pane: "shipping", kind: "image" },
};

export const SETTING_FIELDS: readonly string[] = Object.keys(FIELDS);

export function settingLabel(field: string): string {
  return FIELDS[field]?.label ?? field;
}

export function settingPane(field: string): string | null {
  return FIELDS[field]?.pane ?? null;
}

/** `t` puts the fixed words in the reader's language; what someone typed stays as it is.
 * A value as a person reads it; `null` (never set / cleared) reads "Empty", or what the store then gets. */
export function formatSettingValue(field: string, value: unknown, t: (phrase: string) => string = (p) => p): string {
  const kind = FIELDS[field]?.kind ?? "text";
  if (value === null || value === undefined || value === "") return t(kind === "papers" ? "Built-in look" : kind === "neworder" ? "Built-in form" : kind === "statuses" ? "Built-in names" : "Empty");
  const words = FIELDS[field]?.words?.[String(value)];
  if (words) return t(words);
  const n = typeof value === "number" ? value : Number(value);
  switch (kind) {
    case "bool":
      return t(value ? "On" : "Off");
    case "money":
      return Number.isFinite(n) ? formatPrice(n) : String(value);
    case "percent":
      return `${n}%`;
    case "days":
      return t(`${n} ${n === 1 ? "day" : "days"}`);
    case "hours":
      return t(`${n} ${n === 1 ? "hour" : "hours"}`);
    case "minutes":
      return t(`${n} min`);
    case "set":
      return t("Your own words");
    case "image":
      return t("An image");
    case "features": {
      const entries = typeof value === "object" && value ? Object.entries(value as Record<string, unknown>) : [];
      if (!entries.length) return t("Store defaults");
      return entries.map(([id, on]) => `${t(FEATURE_FLAGS[id as FeatureFlag]?.label ?? id)} ${t(on ? "on" : "off")}`).join(", ");
    }
    case "neworder":
      return newOrderFormWords(value, t);
    case "statuses":
      return statusNamesInWords(value, t);
    case "papers": {
      const saved = paperDesignSchema.safeParse(value);
      if (!saved.success) return t("Empty");
      const papers = PAPER_KINDS.flatMap((paper) => {
        const look = Object.entries(saved.data[paper] ?? {});
        if (!look.length) return [];
        const said = look.map(([part, v]) => `${t(PAPER_PARTS[part as keyof typeof PAPER_PARTS])} ${v === true ? t("on") : v === false ? t("off") : v || t("empty")}`);
        return [`${t(PAPER_NAMES[paper].one)}: ${said.join(", ")}`];
      });
      return papers.join("; ") || t("Built-in look");
    }
    default:
      return typeof value === "object" ? JSON.stringify(value) : String(value);
  }
}
