"use client";

import { listSmsSettingsHistory, restoreSmsSettingsRevision } from "@/lib/api/sms-settings";
import { ChangeHistory } from "./change-history";

const LABELS: Record<string, string> = {
  adminAlertPhones: "Alert phone numbers",
  adminOrderAlertEnabled: "New order alert",
  adminDailyBriefEnabled: "Morning brief",
  adminWeeklyReportEnabled: "Weekly report",
  adminMonthlyReportEnabled: "Monthly report",
  customerSelfConfirmEnabled: "Customer confirms by link",
  customerOrderPlacedEnabled: "Order placed SMS",
  customerOrderConfirmedEnabled: "Order confirmed SMS",
  customerOrderShippedEnabled: "Order shipped SMS",
  customerOrderDeliveredEnabled: "Order delivered SMS",
  customerOrderCancelledEnabled: "Order cancelled SMS",
  customerReviewRequestEnabled: "Review request",
  customerPaymentConfirmedEmailEnabled: "Payment receipt email",
  customerOrderPlacedTemplate: "Order placed text",
  customerOrderConfirmedTemplate: "Order confirmed text",
  customerOrderShippedTemplate: "Order shipped text",
  customerOrderDeliveredTemplate: "Order delivered text",
  customerOrderCancelledTemplate: "Order cancelled text",
};

function formatSmsValue(field: string, value: unknown, t: (phrase: string) => string): string {
  if (typeof value === "boolean") return t(value ? "On" : "Off");
  if (value === null || value === undefined || value === "") return field.endsWith("Template") ? t("Built-in text") : "—";
  return String(value);
}

/** SMS notifications › Recent changes (ERP OS W2). */
export function SmsHistory() {
  return (
    <ChangeHistory
      queryKey={["sms-settings", "history"]}
      invalidate={["sms-settings"]}
      load={listSmsSettingsHistory}
      restore={restoreSmsSettingsRevision}
      label={(f) => LABELS[f] ?? f}
      format={formatSmsValue}
      empty="No changes yet. When anyone saves these settings, what changed shows here and can be put back."
      testId="sms-history"
    />
  );
}
