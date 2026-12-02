"use client";

import { useQuery } from "@tanstack/react-query";
import { Headset } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { getCallStats } from "@/lib/api/phone-calls";

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");
function talk(sec: number) {
  if (sec < 60) return `${sec}s`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? " am" : " pm"}`;
/** Hours with enough calls to judge, best answer rate first. */
const MIN_CALLS_FOR_HOUR = 5;

/** Browser calls (IP Call BD): who called how many customers, how many picked up, talk time and confirmations; and the
 * hours customers answer most. Owner only, like Team. */
export function CallReportCard({ days = 30 }: { days?: number }) {
  const q = useQuery({
    queryKey: ["phone-call-stats", days],
    queryFn: () => {
      const to = new Date();
      return getCallStats(new Date(to.getTime() - days * 86_400_000).toISOString(), to.toISOString());
    },
    staleTime: 60_000,
  });
  const bestHours = (q.data?.byHour ?? [])
    .filter((h) => h.calls >= MIN_CALLS_FOR_HOUR)
    .sort((a, b) => b.answered / b.calls - a.answered / a.calls)
    .slice(0, 3);

  return (
    <Card data-testid="call-report">
      <CardHeader>
        <CardTitle>Calls</CardTitle>
        <p className="text-sm text-fg-muted">Calls made from the browser in this period: how many customers picked up, and when they answer most.</p>
      </CardHeader>
      <CardContent>
        {q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : q.data.totals.calls === 0 ? (
          <EmptyState icon={Headset} title="No browser calls in this period" description="Calls made with Call in browser show here." />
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
