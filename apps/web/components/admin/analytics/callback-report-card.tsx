"use client";

import { useQuery } from "@tanstack/react-query";
import { PhoneMissed } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { getCallbackReport } from "@/lib/api/phone-calls";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");

/** "25 min", "3 h 10 min", "2 days". */
export function waitText(min: number | null): string {
  if (min === null) return "—";
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
  const d = Math.round(min / (24 * 60));
  return `${d} day${d === 1 ? "" : "s"}`;
}

export const callbackReportKey = (days: number) => ["phone-call-callback-report", Math.min(90, days)] as const;

/**
 * Missed calls: how many numbers rang unanswered, how many got a call back and how fast, and who called back. For the
 * owner (audit.view), beside the call report — a customer kept waiting is a lost order, so this is the number to watch.
 */
export function CallbackReportCard({ days = 30 }: { days?: number }) {
  const t = useUiWords();
  const span = Math.min(90, days);
  const q = useQuery({ queryKey: callbackReportKey(span), queryFn: () => getCallbackReport(span), staleTime: 60_000 });
  const r = q.data;

  return (
    <Card data-testid="callback-report">
      <CardHeader>
        <CardTitle><UiText>Missed calls</UiText></CardTitle>
        <p className="text-sm text-fg-muted">
          <UiText>Numbers that rang and nobody picked up, last {span} days: how fast someone called back.{days > 90 ? " (90 days at most.)" : ""}</UiText>
        </p>
      </CardHeader>
      <CardContent>
        {q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : !r ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : r.missed === 0 ? (
          <EmptyState icon={PhoneMissed} title="No missed calls in this period" description="Every customer who rang got an answer." />
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-fg-muted"><UiText>Rang unanswered</UiText></dt>
                <dd className="text-lg font-semibold tabular-nums text-fg">{r.missed}</dd>
              </div>
              <div>
                <dt className="text-fg-muted"><UiText>Called back</UiText></dt>
                <dd className="text-lg font-semibold tabular-nums text-fg">
                  {r.calledBack} <span className="text-sm font-normal text-fg-muted">({pct(r.calledBack, r.missed)})</span>
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted"><UiText>Typical wait</UiText></dt>
                <dd className="text-lg font-semibold tabular-nums text-fg"><UiText>{waitText(r.medianWaitMinutes)}</UiText></dd>
              </div>
              <div>
                <dt className="text-fg-muted"><UiText>Within 30 min</UiText></dt>
                <dd className="text-lg font-semibold tabular-nums text-fg">{pct(r.within30m, r.calledBack)}</dd>
              </div>
            </dl>
            <p className="text-sm text-fg-muted">
              {r.waiting > 0 ? <span className="font-medium text-warning-fg"><UiText>{r.waiting} still waiting</UiText></span> : <UiText>Nobody is waiting</UiText>}
              {r.theyGotThrough > 0 && <> · <UiText>{r.theyGotThrough} rang again and got through</UiText></>}
              {r.dismissed > 0 && <> · <UiText>{r.dismissed} marked no call needed</UiText></>}
            </p>
            {r.byAdmin.length > 0 && (
              <TableContainer>
                <Table aria-label={t("Call backs by person")}>
                  <TableHead>
                    <tr>
                      <TableHeaderCell>Person</TableHeaderCell>
                      <TableHeaderCell align="right">Called back</TableHeaderCell>
                      <TableHeaderCell align="right">Typical wait</TableHeaderCell>
                    </tr>
                  </TableHead>
                  <tbody>
                    {r.byAdmin.map((a) => (
                      <TableRow key={a.adminId}>
                        <TableCell className="font-medium text-fg">{a.name}</TableCell>
                        <TableCell align="right" className="tabular-nums">{a.calledBack}</TableCell>
                        <TableCell align="right" className="tabular-nums"><UiText>{waitText(a.medianWaitMinutes)}</UiText></TableCell>
                      </TableRow>
                    ))}
                  </tbody>
                </Table>
              </TableContainer>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
