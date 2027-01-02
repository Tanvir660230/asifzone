"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { COURIER_TRUST_ADVICE_TEXT, COURIER_TRUST_LEVEL_LABEL, courierTrust, parseBdPhone } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { courierScoreByPhone, type PhoneCourierScore } from "@/lib/api/admin-orders";
import type { PhoneHistory } from "@/lib/admin/phone-history";
import { formatCount, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CourierBreakdown, TRUST_ICON, TRUST_TONE, TRUST_VARIANT } from "./courier-record";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/**
 * Steadfast's record of the number being typed on a new order (2026-12-09): as soon as the phone is a full mobile, its
 * courier record shows under the field — parcels delivered and returned across all shops, other merchants' fraud
 * reports, this store's own history with the number, and the advice. A number checked in the last 7 days is shown as
 * stored (no Steadfast call); "Check again" asks Steadfast now. Admin only; a signal for staff, never a block.
 */
export function PhoneCourierCheck({ phone, history }: { phone: string; history: PhoneHistory | null }) {
  const say = useUiWords();
  const key = parseBdPhone(phone).phone;
  const qc = useQueryClient();
  const queryKey = ["phone-courier-score", key] as const;
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) => courierScoreByPhone(key!, 7, { signal }),
    enabled: !!key,
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (!key) return null;

  // Asks Steadfast now; a failure shows as the card's "Couldn't get the record" state (the query keeps the error).
  const recheck = () => qc.fetchQuery({ queryKey, queryFn: () => courierScoreByPhone(key, 0), staleTime: 0 }).catch(() => undefined);

  const shell = "mt-2 rounded-lg border border-line-subtle bg-surface px-3 py-2.5";
  if (q.isPending) {
    return (
      <div className={cn(shell, "flex items-center gap-2 text-xs text-fg-muted")} aria-live="polite" data-testid="phone-courier-loading">
        <RefreshCw size={13} className="animate-spin" aria-hidden="true" />
        <UiText>Checking this number with Steadfast…</UiText>
      </div>
    );
  }

  const s: PhoneCourierScore | null = q.data ?? null;
  if (q.isError || !s || s.status === "ERROR") {
    return (
      <div className={cn(shell, "flex items-center justify-between gap-2 text-xs text-fg-muted")} data-testid="phone-courier-error">
        <span className="flex items-center gap-1.5">
          <AlertTriangle size={13} className="text-warning-fg" aria-hidden="true" />
          <UiText>Couldn&apos;t get the Steadfast record right now.</UiText>
        </span>
        <button type="button" className="font-medium text-fg underline-offset-2 hover:underline" onClick={() => void q.refetch()}>
          <UiText>Try again</UiText>
        </button>
      </div>
    );
  }

  const t = courierTrust({
    score: {
      successRate: s.successRate,
      totalParcels: s.totalParcels,
      successParcels: s.deliveredCount,
      cancelledParcels: s.cancelledCount,
      fraudReports: s.fraudReports,
      doubtfulReports: s.doubtfulReports,
      fraudCategories: s.fraudCategories,
      otherCouriers: s.otherCouriers ?? [],
    },
    history: history ? { delivered: history.delivered, refused: history.refused } : null,
  });
  const tone = TRUST_TONE[t.level];
  const Icon = TRUST_ICON[t.level];

  return (
    <div className={shell} aria-live="polite" data-testid="phone-courier-check" data-level={t.level}>
      <div className="flex items-start gap-2.5">
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", tone.tile)}>
          <Icon size={16} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge variant={TRUST_VARIANT[t.level]} dot>
              <UiText>{COURIER_TRUST_LEVEL_LABEL[t.level]}</UiText>
            </Badge>
            {t.pct !== null && (
              <span className={cn("text-sm font-semibold tabular-nums", tone.text)} data-testid="phone-courier-pct">
                <UiText>{t.pct}% likely delivered</UiText>
              </span>
            )}
          </div>
          {!t.courier && <p className="mt-1 text-xs text-fg"><UiText>{t.others ? "No parcels with Steadfast yet." : "No parcels with any courier yet — a new buyer."}</UiText></p>}
          {(t.store.delivered > 0 || t.store.refused > 0) && (
            <p className="mt-0.5 text-xs text-fg">
              <UiText>This store: <span className="tabular-nums">{formatCount(t.store.delivered)}</span> delivered</UiText>
              {t.store.refused > 0 && (
                <span className="text-danger-fg">
                  {" "}
                  <UiText>· <span className="tabular-nums">{formatCount(t.store.refused)}</span> refused</UiText>
                </span>
              )}
            </p>
          )}
          {t.reports.count > 0 && (
            <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-danger-fg" data-testid="phone-courier-reports">
              <AlertTriangle size={12} aria-hidden="true" />
              <UiText>{formatCount(t.reports.count)} fraud report{t.reports.count === 1 ? "" : "s"} by other merchants{t.reports.doubtful ? " (Steadfast marks them doubtful)" : ""}</UiText>
            </p>
          )}
          <p className="mt-1 text-xs font-medium text-fg"><UiText>{COURIER_TRUST_ADVICE_TEXT[t.advice]}</UiText></p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {s.checkedAt && <span className="hidden text-caption text-fg-subtle sm:inline"><UiText>{timeAgo(s.checkedAt)}</UiText></span>}
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={say("Check this number with Steadfast again")}
            title={say("Check again")}
            onClick={() => void recheck()}
            disabled={q.isFetching}
            data-testid="phone-courier-recheck"
          >
            <RefreshCw size={14} className={cn(q.isFetching && "animate-spin")} aria-hidden="true" />
          </IconButton>
        </div>
      </div>
      {/* Full width under the verdict, so the five columns have room on a phone. */}
      <CourierBreakdown t={t} compact className="mt-2 border-t border-line-subtle pt-1" />
    </div>
  );
}
