"use client";

import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { formatPrice, orderStatusLabel } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";

function minutes(m: number | null) {
  if (m === null) return "—";
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${(m / 60).toFixed(1)} h`;
  return `${(m / 1440).toFixed(1)} days`;
}

/**
 * Team activity (docs/superpowers/plans/2026-11-18-business-reports.md, Part 3): who confirmed, cancelled, packed and
 * shipped how many orders in the period, and how long after an order came in each admin confirmed it. Courier updates
 * and automations are the last row. Owner only.
 */
export function TeamActivityCard({ days }: { days?: number }) {
  const t = useUiWords();
  const q = useQuery({ queryKey: ["bi-team-activity", days], queryFn: () => analyticsApi.getTeamActivity(days), staleTime: 60_000 });
  const cols = ["confirmed", "cancelled", "packed", "shipped", "delivered", "returned"] as const;
  const LABEL: Record<(typeof cols)[number], string> = { confirmed: orderStatusLabel("CONFIRMED"), cancelled: orderStatusLabel("CANCELLED"), packed: orderStatusLabel("PACKED"), shipped: orderStatusLabel("SHIPPED"), delivered: orderStatusLabel("DELIVERED"), returned: orderStatusLabel("RETURNED") };

  return (
    <Card data-testid="team-activity">
      <CardHeader>
        <CardTitle><UiText>Team</UiText></CardTitle>
        <p className="text-sm text-fg-muted"><UiText>Orders each person moved in this period, how soon after an order came in they confirmed it, and how much price they took off on the orders they confirmed.</UiText></p>
      </CardHeader>
      <CardContent>
        {q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : q.data.people.length === 0 && q.data.automatic.total === 0 ? (
          <EmptyState icon={Users} title="No order moves in this period" />
        ) : (
          <TableContainer>
            <Table aria-label={t("Team activity")}>
              <TableHead>
                <tr>
                  <TableHeaderCell>Person</TableHeaderCell>
                  {cols.map((c) => (
                    <TableHeaderCell key={c} align="right">
                      {LABEL[c]}
                    </TableHeaderCell>
                  ))}
                  <TableHeaderCell align="right">Time to confirm</TableHeaderCell>
                  <TableHeaderCell align="right">Price cut</TableHeaderCell>
                </tr>
              </TableHead>
              <tbody>
                {q.data.people.map((p) => (
                  <TableRow key={p.adminId}>
                    <TableCell className="font-medium text-fg">{p.name}</TableCell>
                    {cols.map((c) => (
                      <TableCell key={c} align="right">
                        {p[c] || "—"}
                      </TableCell>
                    ))}
                    <TableCell align="right"><UiText>{minutes(p.medianMinutesToConfirm)}</UiText></TableCell>
                    <TableCell align="right" className="tabular-nums">
                      {p.discountGiven ? (
                        <>
                          {formatPrice(p.discountGiven)}
                          <span className="block text-xs text-fg-muted">
                            <UiText>{p.discountedOrders} order{p.discountedOrders === 1 ? "" : "s"}</UiText>
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {q.data.automatic.total > 0 && (
                  <TableRow>
                    <TableCell className="text-fg-muted"><UiText>Courier updates &amp; automatic</UiText></TableCell>
                    {cols.map((c) => (
                      <TableCell key={c} align="right" className="text-fg-muted">
                        {q.data.automatic[c] || "—"}
                      </TableCell>
                    ))}
                    <TableCell align="right" className="text-fg-muted">
                      —
                    </TableCell>
                    <TableCell align="right" className="text-fg-muted">
                      —
                    </TableCell>
                  </TableRow>
                )}
              </tbody>
            </Table>
          </TableContainer>
        )}
      </CardContent>
    </Card>
  );
}
