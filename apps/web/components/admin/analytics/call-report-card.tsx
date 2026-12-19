"use client";

import { useQuery } from "@tanstack/react-query";
import { Headset } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { getCallStats } from "@/lib/api/phone-calls";
import { IncomingHoursChart } from "./incoming-hours-chart";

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
        <CardTitle>Calls</CardTitle>
        <p className="text-sm text-fg-muted">Every call on the store line in this period: who called, how many picked up, and when customers ring.</p>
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
                <dt className="text-fg-muted">Calls</dt>
                <dd className="text-lg font-semibold tabular-nums text-fg">{q.data.totals.calls}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">Picked up</dt>
                <dd className="text-lg font-semibold tabular-nums text-fg">{pct(q.data.totals.answered, q.data.totals.calls)}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">Talk time</dt>
                <dd className="text-lg font-semibold tabular-nums text-fg">{talk(q.data.totals.talkSec)}</dd>
              </div>
            </dl>
            {bestHours.length > 0 && (
              <p className="text-sm text-fg-muted">
                Customers answer most at{" "}
                <span className="font-medium text-fg">{bestHours.map((h) => `${hourLabel(h.hour)} (${pct(h.answered, h.calls)})`).join(", ")}</span>.
              </p>
            )}
            {q.data.incoming.calls > 0 && (
              <section className="space-y-2" aria-label="When customers call">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium text-fg">When customers call</h3>
                  <p className="text-sm text-fg-muted tabular-nums">
                    {q.data.incoming.calls} calls in · <span className={q.data.incoming.missed > 0 ? "font-medium text-warning-fg" : undefined}>{pct(q.data.incoming.missed, q.data.incoming.calls)} missed</span>
                  </p>
                </div>
                <IncomingHoursChart hours={q.data.incomingByHour} />
                {missedHours.length > 0 && (
                  <p className="text-sm text-fg-muted">
                    Most missed at <span className="font-medium text-fg">{missedHours.map((h) => `${hourLabel(h.hour)} (${h.missed})`).join(", ")}</span> — have someone on the phone then.
                  </p>
                )}
              </section>
            )}
            <TableContainer>
              <Table aria-label="Calls by person">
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
                      <TableCell align="right" className="tabular-nums">{talk(s.talkSec)}</TableCell>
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
