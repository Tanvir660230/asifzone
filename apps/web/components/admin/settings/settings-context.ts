import type { ReactNode } from "react";
import type { Control, FieldErrors, UseFormRegister, UseFormSetValue } from "react-hook-form";
import type { UpdateSettingsInput } from "@clothing-brand/shared";
import type { useProviderCapabilities } from "@/hooks/use-provider-capabilities";

/** Blueprint V2 P7: each section saves only its own fields (one PATCH → one settings audit entry), so saving one
 * section never sends another section's untouched — possibly stale — values. */
export const SECTIONS = {
  store: ["storeName", "currency", "tagline", "logoUrl", "logoOnDarkUrl", "faviconUrl"],
  seo: ["googleSiteVerification", "seoTitle", "seoDescription", "ogImageUrl"],
  newsletter: ["newsletterHeading", "newsletterText"],
  contact: ["contactEmail", "contactPhone"],
  contactOptions: ["whatsappLabel", "whatsappMessage", "callEnabled", "callLabel", "liveChatEnabled", "liveChatLabel", "tawkPropertyId", "tawkWidgetId"],
  identity: ["legalName", "legalJurisdiction", "addressLine", "addressCity", "addressRegion", "addressPostalCode", "addressCountry", "supportHours"],
  policy: ["returnWindowDays", "returnPolicyKind", "returnConditions", "handlingDaysMin", "handlingDaysMax"],
  exchanges: ["exchangeDaysCustomer", "exchangeDaysOurs"],
  productOrder: ["defaultProductSort"],
  confirmation: ["confirmationMaxUnreached", "confirmationEscalateHours", "confirmationRetryMinutes", "confirmationNextDayHour", "confirmationFreshMinutes", "confirmationLinkWaitMinutes", "confirmationCancelUnreached"],
  dispatch: ["shippedSmsTrigger", "parcelCheckDays", "stuckInTransitDays", "returnNotBackDays"],
  alerts: ["codPendingHours", "duplicateOrderHours", "courierUnpaidDays", "exchangeItemBackDays", "reorderWithinDays", "runOutDays"],
  buying: ["billUnitsCheck"],
  courierFees: ["courierReturnFeeDhaka", "courierReturnFeeOutsideDhaka"],
  production: ["productionEnabled"],
  features: ["featureOverrides"],
  payments: ["codEnabled", "onlinePaymentEnabled", "epsPaymentEnabled"],
  tax: ["taxEnabled", "defaultTaxRate", "shippingTaxable"],
  rewards: ["rewardPointsPerCurrency"],
} as const satisfies Record<string, ReadonlyArray<keyof UpdateSettingsInput>>;
export type SettingsSection = keyof typeof SECTIONS;

/** What a Settings pane needs from the page's one form (ERP v2 wave 7: the page was split into a file per pane). The
 * page owns the form, the save-per-section logic and the loaded settings; a pane only draws its sections. */
export interface SettingsPaneContext {
  register: UseFormRegister<UpdateSettingsInput>;
  control: Control<UpdateSettingsInput>;
  errors: FieldErrors<UpdateSettingsInput>;
  setValue: UseFormSetValue<UpdateSettingsInput>;
  gateways: ReturnType<typeof useProviderCapabilities>;
  sectionFooter: (section: SettingsSection) => ReactNode;
  logoUrl: string | null | undefined;
  logoOnDarkUrl: string | null | undefined;
  faviconUrl: string | null | undefined;
  ogImageUrl: string | null | undefined;
  taxEnabled: boolean | undefined;
  callEnabled: boolean | undefined;
  liveChatEnabled: boolean | undefined;
  codEnabled: boolean | undefined;
  onlinePaymentEnabled: boolean | undefined;
  epsPaymentEnabled: boolean | undefined;
  isLastPaymentMethodEnabled: boolean;
  currencyCode: string;
}
