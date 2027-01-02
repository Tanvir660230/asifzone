import { isValidTimeZone } from "../metrics/business-time";
import { featureOverridesSchema } from "../feature-flags";
import { SUPPORTED_CURRENCIES, isSupportedCurrency } from "../engines/money";
import { z } from "zod";
import { alertNumberFields } from "../alert-numbers";
import { BILL_UNITS_CHECKS } from "../bill-check";
import { nullableEmail, nullableString, nullableMediaUrl } from "./common";
import { labelWordingSchema } from "../label-wording";
import { newOrderFormSchema } from "../new-order-form";
import { orderStatusWordsSchema } from "../status-words";
import { paperDesignSchema } from "../paper-design";

/** A number input left blank (or one this page disabled, like defaultTaxRate while tax is off) comes
 * through react-hook-form's `valueAsNumber` as NaN, not "" or undefined — treat it as "not provided"
 * rather than letting it fail z.number() and silently block the whole form submission. Unlike
 * `nullableNumber`, blank here means "leave the DB default alone" (undefined), not "set to null" —
 * these columns are NOT NULL with defaults, not nullable. */
function undefinedIfBlank(value: unknown) {
  if (value === "" || value === null) return undefined;
  if (typeof value === "number" && Number.isNaN(value)) return undefined;
  return value;
}

function optionalNonNegativeNumber(max?: number) {
  const base = max !== undefined ? z.number().min(0).max(max) : z.number().min(0);
  return z.preprocess(undefinedIfBlank, base.optional());
}

/** A whole number of days that may be cleared: blank/NaN → null (clears the claim), absent → untouched. */
function optionalNullableDays(max: number) {
  return z.preprocess(
    (v) => (v === "" || (typeof v === "number" && Number.isNaN(v)) ? null : v),
    z.number().int().min(1).max(max).nullable().optional(),
  );
}

export const updateSettingsSchema = z.object({
  storeName: z.string().min(1).max(120).optional(),
  tagline: nullableString(200),
  /** Printed beside the logo on product stickers, e.g. "OUTERWEAR". */
  labelTagline: nullableString(40),
  /** The shop's own words for product names on shipping labels (label-wording.ts). */
  labelWording: labelWordingSchema.nullable().optional(),
  paperDesign: paperDesignSchema.nullable().optional(),
  newOrderForm: newOrderFormSchema.nullable().optional(),
  orderStatusWords: orderStatusWordsSchema.nullable().optional(),
  logoUrl: nullableMediaUrl(),
  logoOnDarkUrl: nullableMediaUrl(),
  faviconUrl: nullableMediaUrl(),
  /** Default image for link previews (Open Graph / social) — pages without their own image use it; else the logo. */
  ogImageUrl: nullableMediaUrl(),
  /** Homepage search title and description; empty → the store name and tagline. */
  seoTitle: nullableString(70),
  seoDescription: nullableString(300),
  /** The newsletter block's heading and supporting line; empty → the built-in wording. */
  newsletterHeading: nullableString(80),
  newsletterText: nullableString(300),
  // ISO 4217 code the money engine represents exactly (SUPPORTED_CURRENCIES). Locked once orders exist (Phase 6, P6-4);
  // validity is enforced here so an unsupported code can never become the implied currency of every amount (Phase 7 D-8).
  currency: z
    .string()
    .refine(isSupportedCurrency, { message: `Unsupported currency — use one of: ${SUPPORTED_CURRENCIES.join(", ")}` })
    .optional(),
  // IANA timezone (e.g. "Asia/Dhaka") — the store's business day for metrics and reports (docs/METRICS_REGISTRY.md §1).
  timezone: z
    .string()
    .min(1)
    .max(64)
    .refine(isValidTimeZone, "Unknown timezone")
    .optional(),
  contactEmail: nullableEmail(),
  contactPhone: nullableString(32),
  shippingFeeDhaka: optionalNonNegativeNumber(),
  shippingFeeOutsideDhaka: optionalNonNegativeNumber(),
  courierReturnFeeDhaka: optionalNonNegativeNumber(),
  courierReturnFeeOutsideDhaka: optionalNonNegativeNumber(),
  taxEnabled: z.boolean().optional(),
  defaultTaxRate: z.preprocess(
    (v) => (v === "" || (typeof v === "number" && Number.isNaN(v)) ? null : v),
    z.number().min(0).max(100).nullable().optional(),
  ),
  /** D10: shipping carries VAT (inclusive, at the store rate). Stored in the TaxSetting authority, not StoreSetting. */
  shippingTaxable: z.boolean().optional(),
  rewardPointsPerCurrency: optionalNonNegativeNumber(),
  whatsappMessage: nullableString(500),
  whatsappLabel: z.string().min(1).max(40).optional(),
  callEnabled: z.boolean().optional(),
  callLabel: z.string().min(1).max(40).optional(),
  liveChatEnabled: z.boolean().optional(),
  /** Show Production in the admin even before there is any production data. Visibility only. */
  productionEnabled: z.boolean().optional(),
  /** ERP OS W3: the owner's on/off for switchable admin features. Replaces the whole map when sent. */
  featureOverrides: featureOverridesSchema.optional(),
  liveChatLabel: z.string().min(1).max(40).optional(),
  tawkPropertyId: nullableString(60),
  tawkWidgetId: nullableString(60),
  paymentMethodsImageUrl: nullableMediaUrl(),
  codEnabled: z.boolean().optional(),
  onlinePaymentEnabled: z.boolean().optional(),
  epsPaymentEnabled: z.boolean().optional(),
  googleSiteVerification: nullableString(255),
  // Phase 12 identity (D-2). Optional; blank clears.
  legalName: nullableString(200),
  addressLine: nullableString(300),
  addressCity: nullableString(100),
  addressRegion: nullableString(100),
  addressPostalCode: nullableString(20),
  addressCountry: z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim().toUpperCase()) : v),
    z.string().regex(/^[A-Z]{2}$/, "Use a two-letter ISO country code (e.g. BD)").nullable().optional(),
  ),
  legalJurisdiction: nullableString(120),
  supportHours: nullableString(200),
  // Phase 5 store policy (store-policy.ts). Blank clears = the store makes no such claim.
  returnWindowDays: optionalNullableDays(365),
  returnPolicyKind: z.enum(["RETURN", "EXCHANGE"]).optional(),
  returnConditions: nullableString(200),
  handlingDaysMin: optionalNullableDays(60),
  handlingDaysMax: optionalNullableDays(60),
  // Customer confirmation calls (Order Operations phase 3).
  confirmationMaxUnreached: z.coerce.number().int().min(1, "At least 1").max(10, "At most 10").optional(),
  confirmationEscalateHours: z.coerce.number().int().min(12, "At least 12 hours").max(336, "At most 14 days").optional(),
  confirmationRetryMinutes: z.coerce.number().int().min(15, "At least 15 minutes").max(720, "At most 12 hours").optional(),
  confirmationLinkWaitMinutes: z.coerce.number().int().min(0, "0 or more").max(720, "At most 12 hours").optional(),
  confirmationFreshMinutes: z.coerce.number().int().min(0, "0 or more").max(720, "At most 12 hours").optional(),
  confirmationNextDayHour: z.coerce.number().int().min(6, "From 6").max(21, "Until 21").optional(),
  confirmationCancelUnreached: z.boolean().optional(),
  // The order a category and "All products" open in; the shopper can still pick another.
  defaultProductSort: z.enum(["newest", "best_selling"]).optional(),
  // When the customer's "shipped" SMS goes (Order Operations phase 4, plan M4): at booking, or at the dispatch scan.
  shippedSmsTrigger: z.enum(["BOOKING", "HANDOVER"]).optional(),
  // Courier automation (phase 5, plan M8): days before a parcel counts as stuck in transit / a return as overdue.
  stuckInTransitDays: z.coerce.number().int().min(2, "At least 2 days").max(30, "At most 30 days").optional(),
  ...alertNumberFields,
  billUnitsCheck: z.enum(BILL_UNITS_CHECKS).optional(),
  exchangeDaysCustomer: z.coerce.number().int().min(1, "At least 1 day").max(90, "At most 90 days").optional(),
  exchangeDaysOurs: z.coerce.number().int().min(1, "At least 1 day").max(90, "At most 90 days").optional(),
  parcelCheckDays: z.coerce.number().int().min(1, "At least 1 day").max(14, "At most 14 days").optional(),
  returnNotBackDays: z.coerce.number().int().min(3, "At least 3 days").max(60, "At most 60 days").optional(),
}).refine((s) => s.handlingDaysMin == null || s.handlingDaysMax == null || s.handlingDaysMin <= s.handlingDaysMax, {
  message: "The handling time's minimum can't be more than its maximum",
  path: ["handlingDaysMax"],
});

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
