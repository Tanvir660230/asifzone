"use client";

import { useQuery } from "@tanstack/react-query";
import { Headset } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { getCallStats } from "@/lib/api/phone-calls";
import { IncomingHoursChart } from "./incoming-hours-chart";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");
function talk(sec: number) {
  if (sec < 60) return `${sec}s`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? " am" : " pm"}`;
/** Hours with enough calls to judge, best answer rate first. */
const MIN_CALLS_FOR_HOUR = 5;

/** Calls on the store line (IP Call BD): who called how many customers, how many picked up, talk time and confirmations;
 * the hours customers answer most; and when customers ring — and how many of those rings nobody answered. Owner only,
 * like Team. */
export function CallReportCard({ days = 30 }: { days?: number }) {
  const t = useUiWords();
  const q = useQuery({
    queryKey: ["phone-call-stats", days],
    queryFn: () => {
      const to = new Date();
      return getCallStats(new Date(to.getTime() - days * 86_400_000).toISOString(), to.toISOString());
    },
    staleTime: 60_000,
  });
  // The three hours with the most unanswered rings: where another person on the phone helps most.
  const missedHours = [...(q.data?.incomingByHour ?? [])]
    .filter((h) => h.missed > 0)
    .sort((a, b) => b.missed - a.missed)
    .slice(0, 3)
    .sort((a, b) => a.hour - b.hour);
  const bestHours = (q.data?.byHour ?? [])
    .filter((h) => h.calls >= MIN_CALLS_FOR_HOUR)
    .sort((a, b) => b.answered / b.calls - a.answered / a.calls)
    .slice(0, 3);

  return (
    <Card data-testid="call-report">
      <CardHeader>
        <CardTitle><UiText>Calls</UiText></CardTitle>
        <p className="text-sm text-fg-muted"><UiText>Every call on the store line in this period: who called, how many picked up, and when customers ring.</UiText></p>
      </CardHeader>
      <CardContent>
        {q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : q.data.totals.calls === 0 && q.data.incoming.calls === 0 ? (
          <EmptyState icon={Headset} title="No calls in this period" description="Calls on the store line show here." />
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-fg-muted"><UiText>Calls</UiText></dt>
                <dd className="text-lg font-semibold tabular-nums text-fg">{q.data.totals.calls}</dd>
              </div>
              <div>
                <dt className="text-fg-muted"><UiText>Picked up</UiText></dt>
                <dd className="text-lg font-semibold tabular-nums text-fg">{pct(q.data.totals.answered, q.data.totals.calls)}</dd>
              </div>
              <div>
                <dt className="text-fg-muted"><UiText>Talk time</UiText></dt>
                <dd className="text-lg font-semibold tabular-nums text-fg"><UiText>{talk(q.data.totals.talkSec)}</UiText></dd>
              </div>
            </dl>
            {bestHours.length > 0 && (
              <p className="text-sm text-fg-muted">
                <UiText>Customers answer most at <span className="font-medium text-fg">{bestHours.map((h) => `${hourLabel(h.hour)} (${pct(h.answered, h.calls)})`).join(", ")}</span>.</UiText>
              </p>
            )}
            {q.data.incoming.calls > 0 && (
              <section className="space-y-2" aria-label={t("When customers call")}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium text-fg"><UiText>When customers call</UiText></h3>
                  <p className="text-sm text-fg-muted tabular-nums">
                    <UiText>{q.data.incoming.calls} calls in</UiText> · <span className={q.data.incoming.missed > 0 ? "font-medium text-warning-fg" : undefined}><UiText>{pct(q.data.incoming.missed, q.data.incoming.calls)} missed</UiText></span>
                  </p>
                </div>
                <IncomingHoursChart hours={q.data.incomingByHour} />
                {missedHours.length > 0 && (
                  <p className="text-sm text-fg-muted">
                    <UiText>Most missed at <span className="font-medium text-fg">{missedHours.map((h) => `${hourLabel(h.hour)} (${h.missed})`).join(", ")}</span> — have someone on the phone then.</UiText>
                  </p>
                )}
              </section>
            )}
            <TableContainer>
              <Table aria-label={t("Calls by person")}>
                <TableHead>
                  <tr>
                    <TableHeaderCell>Person</TableHeaderCell>
                    <TableHeaderCell align="right">Calls</TableHeaderCell>
                    <TableHeaderCell align="right">Picked up</TableHeaderCell>
                    <TableHeaderCell align="right">Talk time</TableHeaderCell>
                    <TableHeaderCell align="right">Confirmed</TableHeaderCell>
                  </tr>
                </TableHead>
                <tbody>
                  {q.data.byStaff.map((s) => (
                    <TableRow key={s.adminId ?? "former"}>
                      <TableCell className="font-medium text-fg">{s.name}</TableCell>
                      <TableCell align="right" className="tabular-nums">{s.calls}</TableCell>
                      <TableCell align="right" className="tabular-nums">{pct(s.answered, s.calls)}</TableCell>
                      <TableCell align="right" className="tabular-nums"><UiText>{talk(s.talkSec)}</UiText></TableCell>
                      <TableCell align="right" className="tabular-nums">{s.confirmed}</TableCell>
                    </TableRow>
                  ))}
                </tbody>
              </Table>
            </TableContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
