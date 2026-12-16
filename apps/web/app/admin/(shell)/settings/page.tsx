"use client";

import { useEffect, useMemo, useRef, useState } from "react";








import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";








import { useForm } from "react-hook-form";







import { zodResolver } from "@hookform/resolvers/zod";








import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";








import {
  ArrowUpRight,
  Check,
  CreditCard,
  Headphones,
  Lock,
  Palette,
  Plug,
  RotateCcw,
  Search,
  Truck,
  X,
  type LucideIcon,
} from "lucide-react";








import { updateSettingsSchema, type UpdateSettingsInput } from "@clothing-brand/shared";









import { Button } from "@/components/ui/button";








import { EmptyState, ErrorState } from "@/components/ui/empty-state";








import { Input } from "@/components/ui/input";


























import { toast } from "@/components/ui/toast";















import { IntegrationsPane } from "@/components/admin/integrations-pane";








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








import { SECTIONS, type SettingsPaneContext, type SettingsSection } from "@/components/admin/settings/settings-context";










interface SettingsTabDef {
  value: SettingsTab;
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  sections: readonly SettingsSection[];
}


type SettingsTab = "branding" | "contact" | "operations" | "shipping" | "integrations";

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
    description: "Return policy, calls & courier",
    icon: Truck,
    sections: ["policy", "confirmation", "dispatch", "courierFees"],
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
];

interface QuickFindItem {
  id: string;
  title: string;
  hint: string;
  keywords: string;
  pane?: SettingsTab;
  href?: string;
}

const QUICK_FIND_ITEMS: readonly QuickFindItem[] = [
  { id: "store", title: "Store information & logos", hint: "Store & branding", keywords: "store name currency tagline logo dark favicon", pane: "branding" },
  { id: "seo", title: "Search engines (SEO)", hint: "Store & branding", keywords: "google search console seo title description social sharing og image", pane: "branding" },
  { id: "newsletter", title: "Newsletter sign-up", hint: "Store & branding", keywords: "newsletter footer email subscribe heading", pane: "branding" },
  { id: "contact", title: "Contact email & phone", hint: "Contact & support", keywords: "email phone contact footer", pane: "contact" },
  { id: "contactOptions", title: "Floating contact button", hint: "Contact & support", keywords: "whatsapp direct call live chat tawk floating widget", pane: "contact" },
  { id: "identity", title: "Business identity & address", hint: "Contact & support", keywords: "legal name jurisdiction street address city postal country support hours", pane: "contact" },
  { id: "policy", title: "Store return & dispatch policy", hint: "Orders & delivery", keywords: "return exchange window days conditions handling dispatch time", pane: "operations" },
  { id: "confirmation", title: "Confirmation call rules", hint: "Orders & delivery", keywords: "confirmation call unanswered escalate retry hours minutes", pane: "operations" },
  { id: "dispatch", title: "Dispatch & courier follow-up", hint: "Orders & delivery", keywords: "dispatch steadfast stuck in transit overdue return sms", pane: "operations" },
  { id: "courierFees", title: "Courier return fees & zones", hint: "Orders & delivery", keywords: "courier return fee dhaka outside cancellation loss delivery", pane: "operations" },
  { id: "payments", title: "Payment methods at checkout", hint: "Checkout, tax & rewards", keywords: "cash on delivery cod online payment sslcommerz eps bkash nagad card", pane: "shipping" },
  { id: "tax", title: "Tax & VAT rules", hint: "Checkout, tax & rewards", keywords: "tax vat rate shipping taxable default", pane: "shipping" },
  { id: "rewards", title: "Customer reward points", hint: "Checkout, tax & rewards", keywords: "reward loyalty points currency", pane: "shipping" },
  { id: "integrations", title: "API keys & integrations", hint: "Integrations", keywords: "steadfast meta facebook tiktok pixel sms email sslcommerz eps webhook api key", pane: "integrations" },
  { id: "ext-delivery-zones", title: "Delivery zones & shipping fees", hint: "Settings page", keywords: "delivery zones shipping charge free delivery area dhaka", href: "/admin/settings/delivery-zones" },
  { id: "ext-payment-logos", title: "Payment method badges", hint: "Settings page", keywords: "payment logos badges checkout footer", href: "/admin/payment-methods" },
  { id: "ext-sms", title: "SMS notification templates", hint: "Settings page", keywords: "sms templates order shipped confirmed message", href: "/admin/sms-notifications" },
  { id: "ext-social", title: "Social media links", hint: "Online store", keywords: "facebook instagram youtube tiktok social links", href: "/admin/social-links" },
  { id: "ext-rates", title: "Courier & gateway rate cards", hint: "Books setup", keywords: "steadfast rate card cod charge eps fee", href: "/admin/finance/rates" },
];

const RELATED_PAGES: ReadonlyArray<{ label: string; hint: string; href: string }> = [
  { label: "Delivery zones", hint: "Area shipping fees & free limits", href: "/admin/settings/delivery-zones" },
  { label: "SMS templates", hint: "Order & delivery messages", href: "/admin/sms-notifications" },
  { label: "Payment badges", hint: "Footer & checkout logos", href: "/admin/payment-methods" },
  { label: "Courier & gateway rates", hint: "Steadfast & EPS fee schedule", href: "/admin/finance/rates" },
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
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab: SettingsTab = TABS.find((t) => t.value === searchParams.get("pane"))?.value ?? "branding";
  const setTab = (next: SettingsTab) =>
    router.replace(next === "branding" ? pathname : `${pathname}?pane=${next}`, { scroll: false });

  const [query, setQuery] = useState("");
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
      returnPolicyKind: s.returnPolicyKind ?? "RETURN",
      returnConditions: s.returnConditions,
      handlingDaysMin: s.handlingDaysMin,
      handlingDaysMax: s.handlingDaysMax,
      confirmationMaxUnreached: s.confirmationMaxUnreached ?? 4,
      confirmationEscalateHours: s.confirmationEscalateHours ?? 72,
      confirmationRetryMinutes: s.confirmationRetryMinutes ?? 120,
      confirmationNextDayHour: s.confirmationNextDayHour ?? 10,
      shippedSmsTrigger: s.shippedSmsTrigger ?? "BOOKING",
      stuckInTransitDays: s.stuckInTransitDays ?? 6,
      returnNotBackDays: s.returnNotBackDays ?? 14,
    });
  }, [data, reset]);

  const updateMutation = useMutation({
    mutationFn: settingsApi.updateSettings,
    onSuccess: (saved) => {
      // The response is the whole settings row: the shell (store name, logo) reads it without a refetch.
      queryClient.setQueryData(["settings"], saved);
      toast.success("Saved");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't save"),
  });

  const isSectionDirty = (section: SettingsSection) =>
    SECTIONS[section].some((f) => Boolean((dirtyFields as Record<string, unknown>)[f]));

  const isTabDirty = (t: SettingsTabDef) => t.sections.some(isSectionDirty);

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
              <span className="font-medium text-warning-600">Unsaved changes</span>
            </>
          ) : (
            <>
              <Check className="h-3.5 w-3.5 text-fg-subtle" aria-hidden="true" />
              <span className="text-fg-subtle">Up to date</span>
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

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return QUICK_FIND_ITEMS.filter((item) => {
      const haystack = `${item.title} ${item.hint} ${item.keywords}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    }).slice(0, 6);
  }, [query]);

  function jumpToItem(item: QuickFindItem) {
    setQuery("");
    if (item.href) {
      router.push(item.href);
      return;
    }
    if (item.pane) {
      setTab(item.pane);
      requestAnimationFrame(() => {
        setTimeout(() => {
          document.getElementById(`settings-section-${item.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 40);
      });
    }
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

  const searchBox = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Find a setting…"
        aria-label="Find a setting"
        className="pl-9 pr-8"
      />
      {query && (
        <button
          type="button"
          onClick={() => setQuery("")}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-fg-subtle hover:text-fg"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      {query.trim().length > 0 && (
        <div className="ui-floating absolute inset-x-0 top-full z-20 mt-1.5 p-1.5">
          {searchResults.length > 0 ? (
            <ul className="space-y-0.5">
              {searchResults.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => jumpToItem(item)}
                    className="ui-menu-item justify-between"
                  >
                    <span className="min-w-0 truncate font-medium">{item.title}</span>
                    <span className="shrink-0 text-xs opacity-70">{item.hint}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2.5 py-2 text-xs text-fg-muted">No matching settings found.</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Settings"
        description={activeTabMeta.description}
      />
      <ModuleTabs />

      {/* Mobile & tablet: quick search + swipeable single-row category pills */}
      <div className="mb-4 space-y-3 lg:hidden">
        {searchBox}
        <nav aria-label="Settings categories" className="ui-settings-pill-bar">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = t.value === tab;
            const dirty = isTabDirty(t);
            return (
              <button
                key={t.value}
                type="button"
                data-active={active ? "true" : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => setTab(t.value)}
                className="ui-settings-pill"
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.shortLabel}</span>
                {dirty && <span className="ui-settings-dirty-dot" title="Unsaved changes" />}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="ui-settings-shell">
        {/* Desktop: sticky category navigation rail + quick search + related shortcuts */}
        <aside className="ui-settings-nav" aria-label="Settings navigation">
          {searchBox}

          <nav aria-label="Settings categories" className="ui-settings-nav-list">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = t.value === tab;
              const dirty = isTabDirty(t);
              return (
                <button
                  key={t.value}
                  type="button"
                  data-active={active ? "true" : undefined}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setTab(t.value)}
                  className="ui-settings-nav-item"
                >
                  <span className="ui-settings-nav-icon">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2 text-sm font-medium">
                      <span className="truncate">{t.label}</span>
                      {dirty && <span className="ui-settings-dirty-dot" title="Unsaved changes" />}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-fg-subtle">{t.description}</span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-line-subtle pt-3">
            <p className="mb-2 px-3 text-xs font-medium text-fg-subtle">Related setup</p>
            <div className="space-y-1">
              {RELATED_PAGES.map((item) => (
                <Link key={item.href} href={item.href} className="ui-setting-link-row">
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium text-fg">{item.label}</span>
                    <span className="block truncate text-xs text-fg-subtle">{item.hint}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-fg-subtle" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        </aside>

        {/* Main settings content column */}
        <div className="min-w-0">
          {tab !== "integrations" ? (
            <form onSubmit={(e) => e.preventDefault()} className="space-y-5">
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

          {/* Mobile & tablet related setup shortcuts (desktop shows these in the sticky rail) */}
          <section className="mt-6 border-t border-line-subtle pt-5 lg:hidden">
            <p className="mb-2.5 text-xs font-medium text-fg-subtle">Related setup</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {RELATED_PAGES.map((item) => (
                <Link key={item.href} href={item.href} className="ui-setting-link-row">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-fg">{item.label}</span>
                    <span className="block truncate text-xs text-fg-subtle">{item.hint}</span>
                  </span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
