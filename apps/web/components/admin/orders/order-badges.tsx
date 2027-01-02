import { AlertTriangle, ExternalLink } from "lucide-react";
import type { Order, OrderStatus } from "@clothing-brand/shared";
import { OrderStatusIcon } from "@/components/admin/order-status-icon";
import {
  courierStatusBadgeClass,
  courierStatusDescription,
  courierStatusLabel,
  formatStoreDate,
  formatStoreDateTime,
  orderStatusBadgeClass,
  orderStatusLabel,
  orderStatusShortLabel,
  paymentStatusLabel,
  paymentStatusTextClass,
  timeAgo,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderRisk } from "@/lib/api/admin-analytics";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";
import { courierReason } from "@/lib/admin/sentence-words";

/** Order status pill: icon + words, so the state never depends on color alone. Colors stay centralized in lib/format. */
/** Order hold (docs/ORDER_HOLD.md): "On hold · 26 Nov", or "Hold due" once the date has come. */
export function HoldChip({ holdUntil }: { holdUntil?: string | null }) {
  if (!holdUntil) return null;
  const due = new Date(holdUntil).getTime() <= Date.now();
  return (
    <span
      data-testid="hold-chip"
      title={`On hold until ${formatStoreDateTime(holdUntil)}`}
      className={cn(
        "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2 text-xs font-medium",
        due ? "bg-warning-100 text-warning-fg" : "bg-info-100 text-info-fg",
      )}
    >
      <UiText>{due ? "Hold due" : `On hold · ${formatStoreDate(holdUntil, { day: "numeric", month: "short" })}`}</UiText>
    </span>
  );
}

export function OrderStatusBadge({ status, short = false, className }: { status: OrderStatus; short?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium",
        orderStatusBadgeClass(status),
        className,
      )}
    >
      <OrderStatusIcon status={status} size={12} className="shrink-0" />
      <UiText>{short ? orderStatusShortLabel(status) : orderStatusLabel(status)}</UiText>
    </span>
  );
}

export function paymentMethodLabel(method: Order["paymentMethod"]) {
  return method === "COD" ? "COD" : "Online";
}

/** Method chip + ledger-derived payment status, stacked (table) or inline (cards, detail). */
export function PaymentBadges({
  method,
  status,
  layout = "stack",
  quiet = false,
}: {
  method: Order["paymentMethod"];
  status: Order["paymentStatus"];
  layout?: "stack" | "inline";
  /** Lists: the everyday case — cash on delivery, not collected yet — is one quiet word, so Paid, Partial or a refund
   * stand out instead of hiding among a column of identical "COD · Unpaid" badges. */
  quiet?: boolean;
}) {
  const t = useUiWords();
  if (quiet && method === "COD" && status === "UNPAID") {
    return (
      <span className="text-xs text-fg-subtle" title={t("Cash on delivery — not collected yet")}>
        COD
      </span>
    );
  }
  return (
    <span className={cn("flex", layout === "stack" ? "flex-col items-start gap-1" : "shrink-0 items-center gap-1.5 whitespace-nowrap")}>
      <span
        className={cn(
          "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold",
          method === "COD" ? "bg-surface-hover text-fg" : "bg-info-100 text-info-fg",
        )}
        title={method === "COD" ? t("Cash on delivery") : `${t("Paid online")} (${method})`}
      >
        <UiText>{paymentMethodLabel(method)}</UiText>
      </span>
      <span className={cn("text-xs font-medium", paymentStatusTextClass(status))}><UiText>{paymentStatusLabel(status)}</UiText></span>
    </span>
  );
}

type CourierFacts = Pick<Order, "courierConsignmentId" | "courierStatus" | "courierTrackingLink" | "courierSyncError" | "courierStatusSyncedAt" | "courierExternal">;

/** Courier booking state for a row/card: provider-neutral wording, labels from lib/format. */
/** `hideSyncError`: the list already says the courier sync is failing for many orders at once (a key or connection
 * problem, one banner) — the same red mark on every row would only repeat it. */
export function CourierCell({ order, compact = false, hideSyncError = false }: { order: CourierFacts; compact?: boolean; hideSyncError?: boolean }) {
  const t = useUiWords();
  if (!order.courierConsignmentId) return <span className="whitespace-nowrap text-xs text-fg-subtle"><UiText>Not booked</UiText></span>;
  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex items-center gap-1.5">
        <span
          className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", order.courierExternal ? "bg-surface-hover text-fg" : courierStatusBadgeClass(order.courierStatus ?? ""))}
          title={
            t(order.courierExternal
              ? "Booked on another courier account — its status isn't checked here; set the order's status by hand"
              : order.courierStatus
                ? courierStatusDescription(order.courierStatus)
                : "Booked — status not yet reported")
          }
        >
          <UiText>{order.courierExternal ? "Other account" : order.courierStatus ? courierStatusLabel(order.courierStatus) : "Booked"}</UiText>
        </span>
        {order.courierTrackingLink && (
          <a
            href={order.courierTrackingLink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-fg-subtle hover:bg-accent/[0.05] hover:text-info-fg"
            aria-label={t("Track parcel (opens courier site)")}
            title={t("Track parcel")}
          >
            <ExternalLink size={13} />
          </a>
        )}
        {order.courierSyncError && !hideSyncError && (
          <span className="inline-flex items-center text-danger-fg" title={fill(t("Courier sync failed: {why}"), { why: order.courierSyncError })}>
            <AlertTriangle size={13} aria-hidden="true" />
            <span className="sr-only">{fill(t("Courier sync failed: {why}"), { why: order.courierSyncError })}</span>
          </span>
        )}
      </span>
      {!compact && (
        <span className="text-xs text-fg-subtle">
          {order.courierExternal ? t("Updated by hand") : order.courierStatusSyncedAt ? fill(t("Synced {when}"), { when: t(timeAgo(order.courierStatusSyncedAt)) }) : t("Never synced")}
        </span>
      )}
    </span>
  );
}

/** The short word on a risk pill — the reasons themselves are in the tooltip and for screen readers. */
function riskLabel(risk: OrderRisk): string {
  if (risk.history.refused > 0) return `Refused ${risk.history.refused}×`;
  if (risk.reasons.some((r) => r.startsWith("First order"))) return "Big 1st order";
  if (risk.reasons.some((r) => r.includes("cancelled before"))) return "Cancels";
  return "Check";
}

/** COD risk from the phone's history at this store (§4.8). Nothing for a low-risk order — only what's worth a look — and
 * nothing when the only reason is the courier's score, which the courier record badge (CourierTrustBadge) already shows beside it. */
export function OrderRiskBadge({ risk, iconOnly = false }: { risk: OrderRisk | undefined; /** The triangle alone (phone cards); the words stay for screen readers and in the tooltip. */ iconOnly?: boolean }) {
  const t = useUiWords();
  if (!risk || risk.level === "low") return null;
  if (risk.reasons.every((r) => r.startsWith("Courier success rate"))) return null;
  const why = risk.reasons.map((r) => courierReason(t, r)).join(" · ");
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-px text-xs font-semibold",
        risk.level === "high" ? "bg-danger-100 text-danger-fg" : "bg-warning-100 text-warning-fg",
      )}
      title={why}
    >
      <AlertTriangle size={11} aria-hidden="true" />
      <span className="sr-only">{fill(risk.level === "high" ? t("High COD risk: {why}.") : t("Some COD risk: {why}."), { why })} </span>
      {!iconOnly && <span aria-hidden="true"><UiText>{riskLabel(risk)}</UiText></span>}
    </span>
  );
}
