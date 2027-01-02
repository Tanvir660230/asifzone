"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Activity, AlertTriangle, CheckCircle2, Clock, RefreshCcw, ShieldAlert, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/search-input";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { ListPage } from "@/components/admin/patterns/list-page";
import * as paymentsAdminApi from "@/lib/api/payments-admin";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { codeLabel, formatPrice } from "@/lib/format";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/empty-state";
import { UiText } from "@/components/ui/ui-text";

/** The same words the Online checkouts list uses. */
const SESSION_STATUS: Record<string, { label: string; variant: "success" | "danger" | "warning" | "neutral" }> = {
  SUCCEEDED: { label: "Paid", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
  CANCELLED: { label: "Cancelled", variant: "neutral" },
  EXPIRED: { label: "Expired", variant: "neutral" },
  ACTIVE: { label: "Waiting for payment", variant: "warning" },
};

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function PaymentsOverviewPage() {
  const { data: overview, isLoading, isError, refetch } = useQuery({
    queryKey: ["payments-overview"],
    queryFn: paymentsAdminApi.getPaymentsOverview,
    refetchInterval: 60_000,
  });

  // Support's "a customer called saying their payment failed" lookup — searches every payment
  // attempt for this phone number, including ones that never became an Order (a failed/cancelled
  // pre-order digital-payment checkout only leaves a PaymentSession/Payment trail, see
  // payments-overview.service.ts's searchPaymentAttempts).
  const [phoneInput, setPhoneInput] = useState("");
  const debouncedPhone = useDebouncedValue(phoneInput, 350);
  const { data: searchData, isFetching: searching } = useQuery({
    queryKey: ["payment-attempt-search", debouncedPhone],
    queryFn: ({ signal }) => paymentsAdminApi.searchPaymentAttempts(debouncedPhone, { signal }),
    enabled: debouncedPhone.trim().length >= 4,
  });
  const searchResults = debouncedPhone.trim().length >= 4 ? (searchData?.results ?? []) : [];

  return (
    <ListPage title="Gateway monitor" description="Today's SSLCommerz and EPS checkouts, EPS payments still to check, and refunds to watch. Updates about every minute." className="space-y-8 max-sm:space-y-4">
      {/* Customer lookup */}
      <section>
        <h2 className="ui-group-label mb-3">
          <UiText>Look up a customer&apos;s payment attempts</UiText>
        </h2>
        <Card className="p-4">
          <SearchInput
            wrapperClassName="max-w-sm"
            value={phoneInput}
            onChange={setPhoneInput}
            placeholder="Phone number, 01XXXXXXXXX"
          />
          <p className="mt-2 text-xs text-fg-subtle">
            <UiText>Covers attempts that never became an order too — a failed or abandoned gateway checkout still
            leaves a record here, keyed on the phone number entered at checkout.</UiText>
          </p>

          {debouncedPhone.trim().length >= 4 && (
            <div className="mt-4 divide-y divide-line-subtle border-t border-line-subtle">
              {searching ? (
                <p className="py-4 text-sm text-fg-subtle"><UiText>Searching…</UiText></p>
              ) : searchResults.length === 0 ? (
                <p className="py-4 text-sm text-fg-subtle"><UiText>No payment attempts found for that number.</UiText></p>
              ) : (
                searchResults.map((r) => (
                  <div key={r.sessionId} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Badge variant={SESSION_STATUS[r.status]?.variant ?? "neutral"}><UiText>{SESSION_STATUS[r.status]?.label ?? codeLabel(r.status)}</UiText></Badge>
                      <span className="font-medium text-fg"><UiText>{r.customerName || "Unknown customer"}</UiText></span>
                      <span className="text-fg-subtle">{r.customerPhone}</span>
                      <span className="text-fg-subtle">{r.provider}</span>
                      <span className="text-fg-muted">{formatPrice(r.amount)}</span>
                      {r.orderNumber ? (
                        <Link
                          href={`/admin/orders?search=${r.orderNumber}`}
                          className="font-medium text-fg-muted hover:underline"
                        >
                          {r.orderNumber}
                        </Link>
                      ) : (
                        <span className="text-fg-subtle"><UiText>No order created</UiText></span>
                      )}
                      {r.lastEventNote && <span className="text-xs text-fg-subtle">— {r.lastEventNote}</span>}
                    </div>
                    <span className="shrink-0 text-xs text-fg-subtle"><UiText>{timeAgo(r.createdAt)}</UiText></span>
                  </div>
                ))
              )}
            </div>
          )}
        </Card>
      </section>

      {/* Today */}
      <section>
        {isError && !overview && <ErrorState className="mb-4" title="Payments couldn't be loaded" onRetry={() => void refetch()} />}
        <h2 className="ui-group-label mb-3"><UiText>Today</UiText></h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          {isLoading || !overview ? (
            Array.from({ length: 4 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile
                label="Payment attempts"
                value={overview.attemptsToday.toLocaleString(DISPLAY_LOCALE)}
                icon={<Activity size={18} />}
              />
              <StatTile
                label="Success rate"
                value={overview.attemptsToday > 0 ? `${overview.successRateTodayPct.toFixed(1)}%` : "—"}
                icon={<CheckCircle2 size={18} />}
                tone={overview.successRateTodayPct < 80 && overview.attemptsToday > 0 ? "warning" : "accent"}
              />
              <StatTile
                label="Checkouts in progress"
                value={overview.activeSessionsCount.toLocaleString(DISPLAY_LOCALE)}
                icon={<Clock size={18} />}
              />
              <StatTile
                label="EPS payments to check"
                value={overview.epsReconciliationQueueDepth.toLocaleString(DISPLAY_LOCALE)}
                icon={<RefreshCcw size={18} />}
                tone={overview.epsReconciliationQueueDepth > 0 ? "warning" : "default"}
              />
            </>
          )}
        </div>
        {overview && (
          <p className="mt-2 text-xs text-fg-subtle">
            {overview.attemptsTodayByProvider.length === 0 ? <UiText>No payment attempts yet today.</UiText> : `${overview.attemptsTodayByProvider.map((g) => `${g.provider}: ${g.count}`).join(" · ")}.`}{" "}
            <UiText>EPS payments waiting for a check are looked at again every 5 minutes. A number there is normal, not a backlog.</UiText>
          </p>
        )}
      </section>

      {/* Risk */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Refund risk</UiText></h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          {isLoading || !overview ? (
            Array.from({ length: 2 }).map((_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <Link href="/admin/orders?cancelledButPaid=true">
                <StatTile
                  label="Cancelled but paid"
                  value={overview.cancelledButPaidCount.toLocaleString(DISPLAY_LOCALE)}
                  icon={<ShieldAlert size={18} />}
                  tone={overview.cancelledButPaidCount > 0 ? "warning" : "default"}
                />
              </Link>
              <StatTile
                label="Refunds this month"
                value={`${formatPrice(overview.refundsThisMonthAmount)} · ${overview.refundsThisMonthCount}`}
                icon={<Undo2 size={18} />}
              />
            </>
          )}
        </div>
      </section>

      {/* Recent failures */}
      <section>
        <h2 className="ui-group-label mb-3"><UiText>Recent failures</UiText></h2>
        <Card className="divide-y divide-line-subtle">
          {isLoading || !overview ? (
            <div className="space-y-2 p-5">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : overview.recentFailures.length === 0 ? (
            <p className="p-5 text-sm text-fg-subtle"><UiText>No failed payments recently.</UiText></p>
          ) : (
            overview.recentFailures.map((f, i) => (
              <div key={i} className="flex items-center justify-between gap-4 p-4 text-sm">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle size={16} className="shrink-0 text-danger-fg" />
                  {f.orderNumber ? (
                    <Link href={`/admin/orders?search=${f.orderNumber}`} className="font-medium text-fg hover:underline">
                      {f.orderNumber}
                    </Link>
                  ) : (
                    <span className="font-medium text-fg-subtle"><UiText>No order created</UiText></span>
                  )}
                  <span className="text-fg-subtle">{f.provider}</span>
                </div>
                <span className="text-xs text-fg-subtle"><UiText>{timeAgo(f.failedAt)}</UiText></span>
              </div>
            ))
          )}
        </Card>
      </section>
    </ListPage>
  );
}
