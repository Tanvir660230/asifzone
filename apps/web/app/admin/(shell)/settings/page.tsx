"use client";

import { useEffect, useRef, useState } from "react";








import { useSearchParams } from "next/navigation";








import { useForm } from "react-hook-form";







import { zodResolver } from "@hookform/resolvers/zod";








import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";








import {
  ClipboardPen,
  SlidersHorizontal,
  FileText,
  Check,
  CreditCard,
  Headphones,
  History,
  ListChecks,
  Milestone,
  ListPlus,
  Lock,
  Megaphone,
  Tag,
  Tags,
  Palette,
  Plug,
  RotateCcw,
  Truck,
  type LucideIcon,
} from "lucide-react";








import { readAlertNumbers, readBillUnitsCheck, updateSettingsSchema, type UpdateSettingsInput } from "@clothing-brand/shared";









import { Button } from "@/components/ui/button";








import { EmptyState, ErrorState } from "@/components/ui/empty-state";


































import { toast } from "@/components/ui/toast";















import { IntegrationsPane } from "@/components/admin/integrations-pane";
import { AdSignalsPane } from "@/components/admin/settings/ad-signals-pane";
import { LabelNamesPane } from "@/components/admin/settings/label-names-pane";
import { ReasonsPane } from "@/components/admin/settings/reasons-pane";
import { FieldsPane } from "@/components/admin/settings/fields-pane";
import { AllRulesPane } from "@/components/admin/settings/all-rules-pane";
import { StatusNamesPane } from "@/components/admin/settings/status-names-pane";
import { NewOrderPane } from "@/components/admin/settings/new-order-pane";
import { PapersPane } from "@/components/admin/settings/papers-pane";
import { TagsPane } from "@/components/admin/settings/tags-pane";








import { ModuleTabs } from "@/components/admin/module-tabs";








import { PageHeader } from "@/components/admin/page-header";








import { useCapabilities } from "@/hooks/use-capability";








import { useProviderCapabilities } from "@/hooks/use-provider-capabilities";








import { ApiError } from "@/lib/api-client";








import * as settingsApi from "@/lib/api/settings";
import { storeCurrencyCode } from "@/lib/format";








import { BrandingPane } from "@/components/admin/settings/branding-pane";








import { ContactPane } from "@/components/admin/settings/contact-pane";








import { OperationsPane } from "@/components/admin/settings/operations-pane";








import { PaymentsPane } from "@/components/admin/settings/payments-pane";
import { SETTINGS_HISTORY_KEY, SettingsHistoryPane } from "@/components/admin/settings/history-pane";








import { SECTIONS, type SettingsPaneContext, type SettingsSection } from "@/components/admin/settings/settings-context";
import { SectionJump } from "@/components/admin/settings/section-jump";
import { UiText } from "@/components/ui/ui-text";










interface SettingsTabDef {
  value: SettingsTab;
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  sections: readonly SettingsSection[];
}


type SettingsTab = "branding" | "contact" | "operations" | "shipping" | "integrations" | "ads" | "labels" | "neworder" | "papers" | "reasons" | "statuses" | "tags" | "fields" | "allrules" | "history";

const TABS: readonly SettingsTabDef[] = [
  {
    value: "branding",
    label: "Store & branding",
    shortLabel: "Branding",
    description: "Name, logos, SEO & newsletter",
    icon: Palette,
    sections: ["store", "seo", "newsletter"],
  },
  {
    value: "contact",
    label: "Contact & support",
    shortLabel: "Contact",
    description: "WhatsApp, call, chat & address",
    icon: Headphones,
    sections: ["contact", "contactOptions", "identity"],
  },
  {
    value: "operations",
    label: "Orders & delivery",
    shortLabel: "Orders",
    description: "Return policy, product order, calls, courier & production",
    icon: Truck,
    sections: ["policy", "exchanges", "productOrder", "confirmation", "dispatch", "alerts", "buying", "courierFees", "production", "features"],
  },
  {
    value: "shipping",
    label: "Checkout, tax & rewards",
    shortLabel: "Checkout",
    description: "Payments, VAT & loyalty points",
    icon: CreditCard,
    sections: ["payments", "tax", "rewards"],
  },
  {
    value: "integrations",
    label: "Integrations",
    shortLabel: "Integrations",
    description: "Steadfast, Meta, SMS & gateways",
    icon: Plug,
    sections: [],
  },
  {
    value: "labels",
    label: "Label names",
    shortLabel: "Labels",
    description: "Your own words for products on shipping labels",
    icon: Tag,
    sections: [],
  },
  {
    value: "reasons",
    label: "Reasons",
    shortLabel: "Reasons",
    description: "What staff pick when they cancel, schedule or change a price",
    icon: ListChecks,
    sections: [],
  },
  {
    value: "statuses",
    label: "Status names",
    shortLabel: "Statuses",
    description: "What your team calls each order status",
    icon: Milestone,
    sections: [],
  },
  {
    value: "neworder",
    label: "New order form",
    shortLabel: "New order",
    description: "What staff fill in on New order, and in which order",
    icon: ClipboardPen,
    sections: [],
  },
  {
    value: "papers",
    label: "Papers",
    shortLabel: "Papers",
    description: "How invoices, receipts, vouchers, statements and payslips print",
    icon: FileText,
    sections: [],
  },
  {
    value: "tags",
    label: "Tags",
    shortLabel: "Tags",
    description: "Your own tags for orders and customers",
    icon: Tags,
    sections: [],
  },
  {
    value: "fields",
    label: "Your fields",
    shortLabel: "Fields",
    description: "Your own things to note on orders, customers, suppliers and staff",
    icon: ListPlus,
    sections: [],
  },
  {
    value: "ads",
    label: "Ads & tracking",
    shortLabel: "Ads",
    description: "What Meta and TikTok are told about your orders",
    icon: Megaphone,
    sections: [],
  },
  {
    value: "allrules",
    label: "All rules",
    shortLabel: "All rules",
    description: "Every rule, what it was at first, and who changed it",
    icon: SlidersHorizontal,
    sections: [],
  },
  {
    value: "history",
    label: "Change history",
    shortLabel: "History",
    description: "What changed, who changed it, and putting it back",
    icon: History,
    sections: [],
  },
];





function SettingsLoadingSkeleton() {
  return (
    <div>
      <PageHeader title="Settings" />
      <ModuleTabs />
      <div className="ui-settings-shell">
        <div className="ui-settings-nav">
          <div className="ui-skeleton h-10 w-full rounded-lg" />
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="ui-skeleton h-14 w-full rounded-xl" />
            ))}
          </div>
        </div>
        <div className="space-y-5">
          <div className="ui-settings-card space-y-4">
            <div className="ui-skeleton h-5 w-40" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="ui-skeleton h-10 w-full rounded-lg" />
              <div className="ui-skeleton h-10 w-full rounded-lg" />
              <div className="ui-skeleton h-10 w-full rounded-lg sm:col-span-2" />
            </div>
          </div>
          <div className="ui-settings-card space-y-4">
            <div className="ui-skeleton h-5 w-36" />
            <div className="ui-skeleton h-20 w-full rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  // Which pane is open comes from the link in the settings list (components/admin/settings/settings-frame.tsx).
  const searchParams = useSearchParams();
  const tab: SettingsTab = TABS.find((t) => t.value === searchParams.get("pane"))?.value ?? "branding";

  const [savingSection, setSavingSection] = useState<SettingsSection | null>(null);
  const loaded = useRef(false);
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["settings"],
    queryFn: settingsApi.getSettings,
  });
  const gateways = useProviderCapabilities(); // Phase 12 D-4
  const { can, ready: authReady } = useCapabilities();
  const canManageSettings = can("settings.manage");

  const {
    register,
    control,
    reset,
    watch,
    setValue,
    trigger,
    getValues,
    resetField,
    formState: { errors, dirtyFields },
  } = useForm<UpdateSettingsInput>({ resolver: zodResolver(updateSettingsSchema) });

  const logoUrl = watch("logoUrl");
  const logoOnDarkUrl = watch("logoOnDarkUrl");
  const faviconUrl = watch("faviconUrl");
  const ogImageUrl = watch("ogImageUrl");

  // Filled once: a later refetch must not wipe what's being edited in another section.
  useEffect(() => {
    if (!data || loaded.current) return;
    loaded.current = true;
    const s = data.settings;
    reset({
      storeName: s.storeName,
      tagline: s.tagline,
      logoUrl: s.logoUrl,
      logoOnDarkUrl: s.logoOnDarkUrl,
      faviconUrl: s.faviconUrl,
      ogImageUrl: s.ogImageUrl,
      seoTitle: s.seoTitle,
      seoDescription: s.seoDescription,
      newsletterHeading: s.newsletterHeading,
      newsletterText: s.newsletterText,
      currency: s.currency,
      contactEmail: s.contactEmail,
      contactPhone: s.contactPhone,
      courierReturnFeeDhaka: Number(s.courierReturnFeeDhaka),
      courierReturnFeeOutsideDhaka: Number(s.courierReturnFeeOutsideDhaka),
      taxEnabled: s.taxEnabled,
      defaultTaxRate: s.defaultTaxRate ? Number(s.defaultTaxRate) : undefined,
      shippingTaxable: s.shippingTaxable ?? true,
      rewardPointsPerCurrency: Number(s.rewardPointsPerCurrency),
      whatsappMessage: s.whatsappMessage,
      whatsappLabel: s.whatsappLabel,
      callEnabled: s.callEnabled,
      callLabel: s.callLabel,
      liveChatEnabled: s.liveChatEnabled,
      productionEnabled: s.productionEnabled ?? false,
      featureOverrides: s.featureOverrides ?? {},
      liveChatLabel: s.liveChatLabel,
      tawkPropertyId: s.tawkPropertyId,
      tawkWidgetId: s.tawkWidgetId,
      codEnabled: s.codEnabled,
      onlinePaymentEnabled: s.onlinePaymentEnabled,
      epsPaymentEnabled: s.epsPaymentEnabled,
      googleSiteVerification: s.googleSiteVerification,
      legalName: s.legalName,
      addressLine: s.addressLine,
      addressCity: s.addressCity,
      addressRegion: s.addressRegion,
      addressPostalCode: s.addressPostalCode,
      addressCountry: s.addressCountry,
      legalJurisdiction: s.legalJurisdiction,
      supportHours: s.supportHours,
      returnWindowDays: s.returnWindowDays,
      defaultProductSort: s.defaultProductSort ?? "newest",
      exchangeDaysCustomer: s.exchangeDaysCustomer ?? 3,
      exchangeDaysOurs: s.exchangeDaysOurs ?? 7,
      returnPolicyKind: s.returnPolicyKind ?? "RETURN",
      returnConditions: s.returnConditions,
      handlingDaysMin: s.handlingDaysMin,
      handlingDaysMax: s.handlingDaysMax,
      confirmationMaxUnreached: s.confirmationMaxUnreached ?? 4,
      confirmationEscalateHours: s.confirmationEscalateHours ?? 72,
      confirmationRetryMinutes: s.confirmationRetryMinutes ?? 120,
      confirmationLinkWaitMinutes: s.confirmationLinkWaitMinutes ?? 15,
      confirmationFreshMinutes: s.confirmationFreshMinutes ?? 60,
      confirmationNextDayHour: s.confirmationNextDayHour ?? 10,
      confirmationCancelUnreached: s.confirmationCancelUnreached ?? false,
      shippedSmsTrigger: s.shippedSmsTrigger ?? "BOOKING",
      parcelCheckDays: s.parcelCheckDays ?? 3,
      stuckInTransitDays: s.stuckInTransitDays ?? 6,
      returnNotBackDays: s.returnNotBackDays ?? 14,
      ...readAlertNumbers(s),
      billUnitsCheck: readBillUnitsCheck(s.billUnitsCheck),
    });
  }, [data, reset]);

  const updateMutation = useMutation({
    mutationFn: settingsApi.updateSettings,
    onSuccess: (saved) => {
      // The response is the whole settings row: the shell (store name, logo) reads it without a refetch.
      queryClient.setQueryData(["settings"], saved);
      void queryClient.invalidateQueries({ queryKey: SETTINGS_HISTORY_KEY });
      // Production shows in the menu from the switch (store-capabilities reads it).
      void queryClient.invalidateQueries({ queryKey: ["admin", "store-capabilities"] });
      toast.success("Saved");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't save"),
  });

  const isSectionDirty = (section: SettingsSection) =>
    SECTIONS[section].some((f) => Boolean((dirtyFields as Record<string, unknown>)[f]));


  async function saveSection(section: SettingsSection) {
    const fields = SECTIONS[section];
    if (!(await trigger([...fields]))) return;
    const values = getValues();
    const payload = Object.fromEntries(fields.map((f) => [f, values[f]])) as UpdateSettingsInput;
    setSavingSection(section);
    updateMutation.mutate(payload, {
      onSuccess: () => fields.forEach((f) => resetField(f, { defaultValue: values[f] as never })),
      onSettled: () => setSavingSection(null),
    });
  }

  function discardSection(section: SettingsSection) {
    SECTIONS[section].forEach((f) => resetField(f));
  }

  function sectionFooter(section: SettingsSection) {
    const dirty = isSectionDirty(section);
    const saving = savingSection === section;
    return (
      <div className="ui-settings-footer">
        <div className="flex items-center gap-2 text-xs">
          {dirty ? (
            <>
              <span className="ui-settings-dirty-dot" aria-hidden="true" />
              <span className="font-medium text-warning-fg"><UiText>Unsaved changes</UiText></span>
            </>
          ) : (
            <>
              <Check className="h-3.5 w-3.5 text-fg-subtle" aria-hidden="true" />
              <span className="text-fg-subtle"><UiText>Up to date</UiText></span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {dirty && !saving && (
            <Button type="button" size="sm" variant="ghost" onClick={() => discardSection(section)}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Discard
            </Button>
          )}
          <Button type="button" size="sm" disabled={!dirty || updateMutation.isPending} onClick={() => saveSection(section)}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    );
  }

  const taxEnabled = watch("taxEnabled");
  const callEnabled = watch("callEnabled");
  const liveChatEnabled = watch("liveChatEnabled");
  const codEnabled = watch("codEnabled");
  const onlinePaymentEnabled = watch("onlinePaymentEnabled");
  const epsPaymentEnabled = watch("epsPaymentEnabled");
  const isLastPaymentMethodEnabled =
    (codEnabled ? 1 : 0) + (onlinePaymentEnabled ? 1 : 0) + (epsPaymentEnabled ? 1 : 0) === 1;

  if (isLoading) return <SettingsLoadingSkeleton />;

  if (isError) {
    return (
      <div>
        <PageHeader title="Settings" />
        <ModuleTabs />
        <ErrorState
          title="Couldn't load store settings"
          description="Check your connection and try again."
          onRetry={() => refetch()}
          variant="bordered"
        />
      </div>
    );
  }

  if (authReady && !canManageSettings) {
    return (
      <div>
        <PageHeader title="Settings" />
        <ModuleTabs />
        <EmptyState
          icon={Lock}
          variant="bordered"
          title="Owner access required"
          description="Only store owners can view or change store settings."
        />
      </div>
    );
  }

  const activeTabMeta = TABS.find((t) => t.value === tab) ?? TABS[0]!;
  const currencyCode = storeCurrencyCode();

  const paneCtx: SettingsPaneContext = {
    register,
    control,
    errors,
    setValue,
    gateways,
    sectionFooter,
    logoUrl,
    logoOnDarkUrl,
    faviconUrl,
    ogImageUrl,
    taxEnabled,
    callEnabled,
    liveChatEnabled,
    codEnabled,
    onlinePaymentEnabled,
    epsPaymentEnabled,
    isLastPaymentMethodEnabled,
    currencyCode,
  };

  return (
    <div>
      <PageHeader title={activeTabMeta.label} description={activeTabMeta.description} />
      {tab === "history" ? (
        <SettingsHistoryPane
          current={data?.settings}
          onRestored={(settings) => {
            // The form reloads from the put-back values (it is filled once per load).
            loaded.current = false;
            queryClient.setQueryData(["settings"], { settings });
          }}
        />
      ) : tab === "allrules" ? (
        <AllRulesPane
          onSaved={(settings) => {
            loaded.current = false;
            queryClient.setQueryData(["settings"], { settings });
          }}
        />
      ) : tab === "ads" ? (
        <AdSignalsPane />
      ) : tab === "labels" ? (
        <LabelNamesPane />
      ) : tab === "reasons" ? (
        <ReasonsPane />
      ) : tab === "tags" ? (
        <TagsPane />
      ) : tab === "fields" ? (
        <FieldsPane />
      ) : tab === "statuses" ? (
        <StatusNamesPane />
      ) : tab === "neworder" ? (
        <NewOrderPane />
      ) : tab === "papers" ? (
        <PapersPane />
      ) : tab !== "integrations" ? (
        <form onSubmit={(e) => e.preventDefault()} className="space-y-5">
          <SectionJump key={tab} sections={activeTabMeta.sections} />
          {/* ── 1. Store & branding ──────────────────────────────────────────────────── */}
          {tab === "branding" && <BrandingPane ctx={paneCtx} />}

          {/* ── 2. Contact & support ─────────────────────────────────────────────────── */}
          {tab === "contact" && <ContactPane ctx={paneCtx} />}

          {/* ── 3. Orders & delivery ─────────────────────────────────────────────────── */}
          {tab === "operations" && <OperationsPane ctx={paneCtx} />}

          {/* ── 4. Checkout, tax & rewards (pane=shipping kept for deep links & E2E) ── */}
          {tab === "shipping" && <PaymentsPane ctx={paneCtx} />}
        </form>
      ) : (
        /* Its own forms per integration — outside the settings form (forms can't nest). */
        <div id="settings-section-integrations">
          <IntegrationsPane />
        </div>
      )}
    </div>
  );
}
