"use client";

import {
  AlertOctagon,
  Banknote,
  Copy,
  FlaskConical,
  ClipboardCheck,
  BookOpen,
  Bug,
  CheckCircle2,
  Clock,
  CreditCard,
  MessageSquare,
  PackageX,
  PhoneCall,
  RotateCcw,
  ShieldAlert,
  Star,
  Truck,
  Undo2,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { readAlertNumbers } from "@clothing-brand/shared";
import { getSettings } from "@/lib/api/settings";
import { Card } from "@/components/ui/card";
import { QueueActionCard, QueueItem, QUEUE_SEVERITY_ORDER, type QueueItemData } from "@/components/admin/queue-item";
import { cn } from "@/lib/utils";
import type { OrderStats } from "@/lib/api/admin-orders";
import type { PaymentsOverview } from "@/lib/api/payments-admin";
import type { FinanceAlert } from "@/lib/api/finance";
import { formatPrice } from "@/lib/format";
import { UiText } from "@/components/ui/ui-text";

type ActionItem = QueueItemData;
const SEVERITY_ORDER = QUEUE_SEVERITY_ORDER;

/** The verb on a lead card (design programme 2026-12-24): what doing the item means, in one word. */
const ACTION_VERB: Record<string, string> = {
  "cancelled-paid": "Refund",
  "refund-due": "Refund",
  "payment-failures": "Check",
  "site-errors": "Check",
  "risky-courier": "Verify",
  "cod-pending-48h": "Review",
  "parcels-to-receive": "Follow up",
  "parcels-to-inspect": "Inspect",
  "duplicate-purchases": "Check",
  "count-losses": "Approve",
  "fill-failures": "Fix",
  "follow-up": "Call",
  "courier-issue": "Resolve",
  returns: "Decide",
  "eps-queue": "Reconcile",
  pending: "Confirm",
  "low-stock": "Restock",
  reviews: "Moderate",
  feedback: "Reply",
};
/** At most this many lead the queue as cards; the rest sit under them as a quiet list (ChatGPT audit: 3-5 urgent at most). */
const LEAD_MAX = 4;

interface ActionCenterProps {
  orderStats?: OrderStats;
  payments?: PaymentsOverview;
  pendingReviews?: number;
  unreadFeedback?: number;
  lowStockCount?: number;
  /** Finance alerts (docs/FINANCE_ALERTS.md) by severity — only for roles that read the books. */
  financeAlerts?: { critical: number; warning: number };
  /** The alerts themselves: critical ones and the courier's unpaid parcels get a row of their own, by name. */
  financeAlertList?: FinanceAlert[];
  /** Open errors from the last 24 h (Site health) — only for roles with ops.read. */
  openErrors?: number;
  /** Receipts flagged as a possible duplicate, not explained (blueprint P0.3) — only for roles that read purchasing. */
  possibleDuplicatePurchases?: number;
  /** Stock work waiting on a person — only for roles that read stock. */
  stockWaiting?: { countLossesToApprove: number; fillFailures: number };
  /** Parcels cancelled after shipping still out with the courier (P1.5). */
  parcelsToReceive?: { total: number; overdue: number; followUpDays: number; toInspect: number };
  /** Orders not booked yet whose courier record is Risky (2026-12-08) — only for roles that read orders. */
  riskyCourierWaiting?: number;
  loading: boolean;
}

/** Everything waiting on an admin, as a to-do list: only non-zero items show, most urgent first, each one a link straight
 * to the filtered list where it gets done. An empty list is the goal — it renders as an explicit "all clear". */
export function ActionCenter({ orderStats, payments, pendingReviews, unreadFeedback, lowStockCount, financeAlerts, financeAlertList, openErrors, possibleDuplicatePurchases, stockWaiting, parcelsToReceive, riskyCourierWaiting, loading }: ActionCenterProps) {
  const q = orderStats?.queueCounts;
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings, staleTime: 5 * 60 * 1000 });
  const { codPendingHours } = readAlertNumbers(settings.data?.settings);
  // The overview's failure list reaches back weeks; only the last day's are still worth chasing.
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const freshFailures = payments?.recentFailures.filter((f) => new Date(f.failedAt).getTime() >= dayAgo).length ?? 0;
  // Every finance alert is a row of its own with its own link (blueprint P1.2: Home shows every existing alert type — none
  // is folded away), most urgent first by the alert's own severity.
  const financeRows: ActionItem[] = (financeAlertList ?? []).map((a) => ({
    key: `finance-${a.key}`,
    label: a.amount ? `${a.title} · ${formatPrice(Math.round(a.amount))}` : a.title,
    hint: a.action,
    count: Math.max(1, a.count),
    href: a.href,
    severity: a.severity,
    icon: a.key === "courier.unpaid" ? Truck : BookOpen,
    // The alert's own next step ("Start the books") is the card's verb when it is short enough for a button.
    action: a.action && a.action.length <= 10 ? a.action : undefined,
  }));
  const candidates: ActionItem[] = [
    {
      key: "cancelled-paid",
      label: "Cancelled but paid",
      hint: "Money was collected on a cancelled order — refund it",
      count: orderStats?.cancelledButPaidCount ?? 0,
      href: "/admin/orders?queue=cancelledButPaid",
      severity: "critical",
      icon: AlertOctagon,
    },
    {
      key: "refund-due",
      label: "Returned · refund due",
      hint: "Returned parcels still holding the customer's money",
      count: q?.refundDue ?? 0,
      href: "/admin/orders?queue=refundDue",
      severity: "critical",
      icon: Undo2,
    },
    {
      key: "payment-failures",
      label: "Failed payments (24h)",
      hint: "Gateway failures today — check whether the customer retried",
      count: freshFailures,
      href: "/admin/payments/overview",
      severity: "critical",
      icon: CreditCard,
    },
    {
      key: "site-errors",
      label: "Site errors (24h)",
      hint: "Something broke on the server or in a visitor's browser",
      count: openErrors ?? 0,
      href: "/admin/system-health#errors",
      severity: "warning",
      icon: Bug,
    },
    {
      // The Courier record (2026-12-08): a parcel to a number that mostly refuses costs the delivery both ways.
      key: "risky-courier",
      label: "Risky orders waiting",
      hint: "Weak courier record — call, or ask the delivery charge in advance before sending",
      count: riskyCourierWaiting ?? 0,
      href: "/admin/analytics/operations?view=courier-check",
      severity: "warning",
      icon: ShieldAlert,
    },
    {
      // Owner decision Q6: a COD order still unconfirmed after the store's codPendingHours (48 by default) — reviewed by a person; nothing is released automatically
      key: "cod-pending-48h",
      label: `COD orders pending over ${codPendingHours} h`,
      hint: "Review each order — confirm, call or cancel; stock stays held until you decide",
      count: q?.codPendingStale ?? 0,
      href: "/admin/orders?queue=codPendingStale",
      severity: "warning",
      icon: Banknote,
    },
    {
      // Parcels on their way back (Orders › Coming back). Owner decision Q-B: past the store's returnNotBackDays
      // (Settings › Dispatch, 14 by default) one not back yet is a follow-up — Orders › Return overdue.
      key: "parcels-to-receive",
      label: parcelsToReceive?.overdue ? `Parcels not back after ${parcelsToReceive.followUpDays} days` : "Parcels to receive",
      hint: "Cancelled or returned — receive each parcel on its order when it is back",
      count: parcelsToReceive?.overdue || parcelsToReceive?.total || 0,
      href: parcelsToReceive?.overdue ? "/admin/orders?queue=returnOverdue" : "/admin/orders?queue=comingBack",
      severity: parcelsToReceive?.overdue ? "warning" : "info",
      icon: PackageX,
    },
    {
      // Back in hand, not yet inspected: its units become stock only at the inspection (owner decision M2 / D-OO1).
      key: "parcels-to-inspect",
      label: "Parcels to inspect",
      hint: "Back at the shop — inspect each one on its order to put the good units back in stock",
      count: parcelsToReceive?.toInspect ?? 0,
      href: "/admin/orders?queue=inspectionPending",
      severity: "info",
      icon: PackageX,
    },
    {
      key: "duplicate-purchases",
      label: "Possible duplicate purchases",
      hint: "Purchases that look like one already entered — check before paying twice",
      count: possibleDuplicatePurchases ?? 0,
      href: "/admin/finance/goods-receipts",
      severity: "warning",
      icon: Copy,
    },
    {
      key: "count-losses",
      label: "Count losses to approve",
      hint: "A count found less than the books — approve or reject the write-off",
      count: stockWaiting?.countLossesToApprove ?? 0,
      href: "/admin/stock",
      severity: "warning",
      icon: ClipboardCheck,
    },
    {
      key: "fill-failures",
      label: "Bottles not filled at booking",
      hint: "A booked parcel's bottles are still owed — try the fill again",
      count: stockWaiting?.fillFailures ?? 0,
      href: "/admin/stock",
      severity: "warning",
      icon: FlaskConical,
    },
    {
      key: "follow-up",
      label: "Follow-up calls due",
      hint: "Pending orders whose confirmation call is due now",
      count: orderStats?.followUpDue ?? 0,
      href: "/admin/orders?queue=followUpDue",
      severity: "warning",
      icon: PhoneCall,
    },
    {
      key: "courier-issue",
      label: "Courier issues",
      hint: "On hold with the courier or failing to sync",
      count: q?.courierIssue ?? 0,
      href: "/admin/orders?queue=courierIssue",
      severity: "warning",
      icon: Truck,
    },
    {
      key: "returns",
      label: "Return requests",
      hint: "Returns & exchanges waiting for a decision",
      count: orderStats?.returnRequestsPending ?? 0,
      href: "/admin/return-requests",
      severity: "warning",
      icon: RotateCcw,
    },
    {
      key: "eps-queue",
      label: "Payments to reconcile",
      hint: "Gateway sessions awaiting reconciliation",
      count: payments?.epsReconciliationQueueDepth ?? 0,
      href: "/admin/payments/overview",
      severity: "warning",
      icon: CreditCard,
    },
    {
      key: "pending",
      label: "Orders waiting",
      hint: "Pending or confirmed, not packed yet",
      count: orderStats?.pending ?? 0,
      href: "/admin/orders?status=PENDING,CONFIRMED",
      severity: "info",
      icon: Clock,
    },
    {
      key: "low-stock",
      label: "Low-stock items",
      hint: "Variants at or below their reorder level",
      count: lowStockCount ?? 0,
      href: "/admin/inventory",
      severity: "info",
      icon: PackageX,
    },
    {
      key: "reviews",
      label: "Reviews to moderate",
      hint: "New product reviews waiting for approval",
      count: pendingReviews ?? 0,
      href: "/admin/reviews",
      severity: "info",
      icon: Star,
    },
    // Without the list (still loading, or an older API), fall back to the counts.
    ...(financeAlertList
      ? financeRows
      : [
          { key: "finance-critical", label: "Finance problems", hint: "Postings that failed, checks that differ or cash forecast below zero", count: financeAlerts?.critical ?? 0, href: "/admin/finance/month-end", severity: "critical" as const, icon: BookOpen },
          { key: "finance-todo", label: "Finance to-dos", hint: "Approvals, bills and costs due, months to close", count: financeAlerts?.warning ?? 0, href: "/admin/finance/month-end", severity: "warning" as const, icon: BookOpen },
        ]),
    {
      key: "feedback",
      label: "Unread messages",
      hint: "Customer feedback nobody has opened yet",
      count: unreadFeedback ?? 0,
      href: "/admin/feedback",
      severity: "info",
      icon: MessageSquare,
    },
  ];

  const items = candidates
    .filter((i) => i.count > 0)
    .map((i) => ({ ...i, action: i.action ?? ACTION_VERB[i.key] ?? (i.key.startsWith("finance-") ? "Open" : undefined) }))
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const urgent = items.filter((i) => i.severity === "critical").length;
  // Lead: the critical and warning items, most urgent first, up to LEAD_MAX. Info items never lead — they wait in the list.
  const lead = items.filter((i) => i.severity !== "info").slice(0, LEAD_MAX);
  const rest = items.filter((i) => !lead.includes(i));

  return (
    <Card id="work-queue" className="scroll-mt-20 overflow-hidden" data-testid="work-queue">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <h2 className="ui-heading"><UiText>Needs action now</UiText></h2>
          {!loading && items.length > 0 && (
            <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold tabular-nums text-accent-fg">{items.length}</span>
          )}
        </div>
        {!loading && urgent > 0 && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-danger-fg">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-danger-solid opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-danger-solid" />
            </span>
            <UiText>{urgent} urgent</UiText>
          </span>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-px bg-line-subtle md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 bg-surface px-5 py-4">
              <div className="h-9 w-9 shrink-0 rounded-xl ui-skeleton" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-32 rounded ui-skeleton" />
                <div className="h-3 w-48 rounded ui-skeleton" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex items-center gap-4 px-5 py-6 sm:px-6 max-sm:py-5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success-fg">
            <CheckCircle2 size={22} />
          </div>
          <div>
            <p className="font-medium text-fg"><UiText>All clear</UiText></p>
            <p className="text-sm text-fg-muted"><UiText>Nothing is waiting on you right now — no refunds, calls, returns or messages pending.</UiText></p>
          </div>
        </div>
      ) : (
        <>
          {lead.length > 0 && (
            <ul className={cn("grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 sm:gap-3 sm:p-5", lead.length >= 3 && "lg:grid-cols-4", lead.length === 3 && "sm:max-lg:[&>li:last-child]:col-span-2")} aria-label="Most urgent">
              {lead.map((item) => (
                <QueueActionCard key={item.key} item={item} />
              ))}
            </ul>
          )}
          {rest.length > 0 && (
            <>
              <p className={cn("px-5 pb-1.5 text-xs font-medium text-fg-muted sm:px-6", lead.length > 0 ? "border-t border-line-subtle pt-3" : "pt-4")}><UiText>{lead.length > 0 ? "Less urgent" : "Waiting on you"}</UiText></p>
              {/* gap-px over a tinted background draws hairline dividers between cells in any column count. */}
              <ul className={cn("grid grid-cols-1 gap-px bg-line-subtle", rest.length > 1 && "md:grid-cols-2")}>
                {rest.map((item) => (
                  <QueueItem key={item.key} item={item} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Card>
  );
}
