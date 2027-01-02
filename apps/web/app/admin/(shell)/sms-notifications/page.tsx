"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  updateSmsSettingsSchema,
  DEFAULT_CUSTOMER_SMS_TEMPLATES,
  type UpdateSmsSettingsInput,
  type CustomerSmsTouchpoint,
} from "@clothing-brand/shared";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { FormSection } from "@/components/admin/form-section";
import { FormPage } from "@/components/admin/patterns/form-page";
import { PageHeader } from "@/components/admin/page-header";
import { SmsHistory } from "@/components/admin/settings/sms-history";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { toast } from "@/components/ui/toast";
import * as smsSettingsApi from "@/lib/api/sms-settings";
import { ApiError } from "@/lib/api-client";
import { useCapabilities } from "@/hooks/use-capability";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/empty-state";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const CUSTOMER_TOUCHPOINTS = [
  {
    touchpoint: "PLACED" as CustomerSmsTouchpoint,
    enabledField: "customerOrderPlacedEnabled",
    templateField: "customerOrderPlacedTemplate",
    label: "Order placed",
    helpText: "Sent the moment a customer completes checkout.",
  },
  {
    touchpoint: "CONFIRMED" as CustomerSmsTouchpoint,
    enabledField: "customerOrderConfirmedEnabled",
    templateField: "customerOrderConfirmedTemplate",
    label: "Order confirmed",
    helpText: "Sent when an order is marked Confirmed (or paid online).",
  },
  {
    touchpoint: "SHIPPED" as CustomerSmsTouchpoint,
    enabledField: "customerOrderShippedEnabled",
    templateField: "customerOrderShippedTemplate",
    label: "Order shipped",
    helpText: "Sent when an order is marked Shipped.",
  },
  {
    touchpoint: "DELIVERED" as CustomerSmsTouchpoint,
    enabledField: "customerOrderDeliveredEnabled",
    templateField: "customerOrderDeliveredTemplate",
    label: "Order delivered",
    helpText: "Sent when an order is marked Delivered.",
  },
  {
    touchpoint: "CANCELLED" as CustomerSmsTouchpoint,
    enabledField: "customerOrderCancelledEnabled",
    templateField: "customerOrderCancelledTemplate",
    label: "Order cancelled",
    helpText: "Sent when an order is marked Cancelled.",
  },
] as const;

export default function SmsNotificationsPage() {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["sms-settings"], queryFn: smsSettingsApi.getSmsSettings });
  const { can, ready: adminReady } = useCapabilities();
  const canManageSettings = can("settings.manage");

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<UpdateSmsSettingsInput>({ resolver: zodResolver(updateSmsSettingsSchema) });

  useEffect(() => {
    if (!data) return;
    const s = data.settings;
    reset({
      adminAlertPhones: s.adminAlertPhones,
      adminOrderAlertEnabled: s.adminOrderAlertEnabled,
      adminDailyBriefEnabled: s.adminDailyBriefEnabled,
      adminWeeklyReportEnabled: s.adminWeeklyReportEnabled,
      adminMonthlyReportEnabled: s.adminMonthlyReportEnabled,
      customerReviewRequestEnabled: s.customerReviewRequestEnabled,
      customerSelfConfirmEnabled: s.customerSelfConfirmEnabled,
      customerOrderPlacedEnabled: s.customerOrderPlacedEnabled,
      customerOrderConfirmedEnabled: s.customerOrderConfirmedEnabled,
      customerOrderShippedEnabled: s.customerOrderShippedEnabled,
      customerOrderDeliveredEnabled: s.customerOrderDeliveredEnabled,
      customerOrderCancelledEnabled: s.customerOrderCancelledEnabled,
      customerPaymentConfirmedEmailEnabled: s.customerPaymentConfirmedEmailEnabled,
      customerOrderPlacedTemplate: s.customerOrderPlacedTemplate,
      customerOrderConfirmedTemplate: s.customerOrderConfirmedTemplate,
      customerOrderShippedTemplate: s.customerOrderShippedTemplate,
      customerOrderDeliveredTemplate: s.customerOrderDeliveredTemplate,
      customerOrderCancelledTemplate: s.customerOrderCancelledTemplate,
    });
  }, [data, reset]);

  const updateMutation = useMutation({
    mutationFn: smsSettingsApi.updateSmsSettings,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sms-settings"] });
      toast.success("SMS settings saved");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to save SMS settings"),
  });

  const adminOrderAlertEnabled = watch("adminOrderAlertEnabled");
  const adminDailyBriefEnabled = watch("adminDailyBriefEnabled");
  const adminWeeklyReportEnabled = watch("adminWeeklyReportEnabled");
  const adminMonthlyReportEnabled = watch("adminMonthlyReportEnabled");

  if (isLoading) return <Skeleton className="h-96 w-full rounded-2xl" />;
  if (isError) return <ErrorState title="SMS settings couldn't be loaded" onRetry={() => void refetch()} />;

  if (adminReady && !canManageSettings) {
    return (
      <div>
        <PageHeader title="SMS notifications" />
        <ModuleTabs />
        <p className="text-sm text-fg-muted"><UiText>Only store owners can view or change SMS notification settings.</UiText></p>
      </div>
    );
  }

  return (
    <FormPage
      title="SMS notifications"
      description="Text messages sent automatically as an order moves along, through BulkSMSBD."
      onSubmit={handleSubmit((values) => updateMutation.mutate(values))}
      dirty={isDirty}
      saving={isSubmitting || updateMutation.isPending}
      saveLabel="Save settings"
    >
      <FormSection
        title="Admin alerts"
        description="Texts to your own phone: each new order as it comes in, and a short summary of yesterday every morning."
      >
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...register("adminOrderAlertEnabled")} />
            <UiText>Text me when a new order comes in</UiText>
          </label>
          <label className="flex items-start gap-2 text-sm text-fg">
            <Checkbox className="mt-0.5" {...register("adminDailyBriefEnabled")} />
            <span>
              <UiText>Text me yesterday&rsquo;s summary every morning</UiText>
              <span className="block text-xs text-fg-subtle">
                <UiText>Around 9 am: orders, sales, deliveries and what&rsquo;s waiting to be confirmed or sent. One SMS per phone a day.</UiText>
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-fg">
            <Checkbox className="mt-0.5" {...register("adminWeeklyReportEnabled")} data-testid="weekly-report-toggle" />
            <span>
              <UiText>Text me a weekly report every Saturday</UiText>
              <span className="block text-xs text-fg-subtle">
                <UiText>This month so far against its targets: sales, orders, delivered, returns, profit and ads. One SMS per phone a week.</UiText>
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-fg">
            <Checkbox className="mt-0.5" {...register("adminMonthlyReportEnabled")} data-testid="monthly-report-toggle" />
            <span>
              <UiText>Text me a monthly report on the 1st</UiText>
              <span className="block text-xs text-fg-subtle"><UiText>The month that just ended, the same figures as Reports › Scorecard.</UiText></span>
            </span>
          </label>
          <div>
            <Label htmlFor="adminAlertPhones">Alert phone numbers</Label>
            <Input
              id="adminAlertPhones"
              placeholder="01712345678, 01898765432"
              disabled={!adminOrderAlertEnabled && !adminDailyBriefEnabled && !adminWeeklyReportEnabled && !adminMonthlyReportEnabled}
              {...register("adminAlertPhones")}
            />
            <p className="mt-1 text-xs text-fg-subtle"><UiText>Comma-separated if you want more than one phone to receive these texts.</UiText></p>
            {errors.adminAlertPhones && <p className="ui-field-error"><UiText>{errors.adminAlertPhones.message}</UiText></p>}
          </div>
        </div>
      </FormSection>

      <FormSection
        title="Customer notifications"
        description="Each message can be switched off, and its wording edited, independently. Placeholders {customerName}, {orderNumber}, {total} and {storeName} are filled in automatically when the SMS is sent. {confirmLink} places the confirm link (order placed only)."
      >
        <div className="space-y-5">
          {CUSTOMER_TOUCHPOINTS.map((t) => (
            <div key={t.enabledField} className="ui-inset p-4">
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm font-medium text-fg">
                  <Checkbox {...register(t.enabledField)} />
                  <UiText>{t.label}</UiText>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setValue(t.templateField, DEFAULT_CUSTOMER_SMS_TEMPLATES[t.touchpoint], {
                      shouldDirty: true,
                    })
                  }
                  className="text-xs text-fg-subtle underline hover:text-fg"
                >
                  <UiText>Reset to default</UiText>
                </button>
              </div>
              <p className="mt-0.5 text-xs text-fg-subtle"><UiText>{t.helpText}</UiText></p>
              <Textarea
                className="mt-2"
                aria-label={`${say(t.label)} SMS`}
                rows={4}
                maxLength={320}
                placeholder={DEFAULT_CUSTOMER_SMS_TEMPLATES[t.touchpoint]}
                {...register(t.templateField)}
              />
              {errors[t.templateField] && (
                <p className="ui-field-error"><UiText>{errors[t.templateField]?.message}</UiText></p>
              )}
              {t.touchpoint === "PLACED" && (
                <label className="mt-3 flex items-start gap-2 border-t border-line-subtle pt-3 text-sm text-fg" data-testid="self-confirm-toggle">
                  <Checkbox className="mt-0.5" {...register("customerSelfConfirmEnabled")} />
                  <span>
                    <span className="font-medium"><UiText>Let customers confirm by SMS link</UiText></span>
                    <span className="mt-0.5 block text-xs text-fg-subtle">
                      <UiText>Cash-on-delivery orders get a link in this SMS. The order then waits in Call later (15 minutes unless changed in Settings, Orders &amp; delivery): customers who confirm (or
                      cancel) there never need a call; the rest come up in Call now. With the default wording the message becomes a
                      short &ldquo;confirm here&rdquo; text.</UiText>
                    </span>
                  </span>
                </label>
              )}
            </div>
          ))}
        </div>
      </FormSection>
      <FormSection
        title="Review requests"
        description="Two days after an order is delivered, one SMS asks the customer to rate what they bought. The link opens their order's products with stars — no account needed. Reviews wait for your approval in Reviews before they show."
      >
        <label className="flex items-center gap-2 text-sm font-medium text-fg" data-testid="review-request-toggle">
          <Checkbox {...register("customerReviewRequestEnabled")} />
          <UiText>Ask for a review two days after delivery</UiText>
        </label>
      </FormSection>

      <FormSection
        title="Payment confirmation email"
        description="A receipt emailed to the customer when an online payment (EPS or SSLCommerz) settles. Sent alongside the 'Order confirmed' SMS above, only when the order has an email on file."
      >
        <label className="flex items-center gap-2 text-sm font-medium text-fg">
          <Checkbox {...register("customerPaymentConfirmedEmailEnabled")} />
          <UiText>Email a receipt when payment is confirmed</UiText>
        </label>
      </FormSection>

      <SmsHistory />
    </FormPage>
  );
}
