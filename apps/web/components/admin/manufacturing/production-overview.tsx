"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Factory } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/admin/empty-state";
import { MO_STATUS_BADGE, MO_STATUS_LABEL } from "@/components/admin/manufacturing/status";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as mfg from "@/lib/api/manufacturing";
import type { ProductionOrderStatus } from "@/lib/api/manufacturing";
import { formatPrice, upperFirst } from "@/lib/format";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const pct = (v: number | null) => (v === null ? "—" : `${v.toLocaleString(DISPLAY_LOCALE, { maximumFractionDigits: 1 })}%`);
const STATUS_ORDER: ProductionOrderStatus[] = ["DRAFT", "APPROVED", "IN_PRODUCTION", "PARTIALLY_RECEIVED", "RECEIVED", "CLOSED"];

/** Production at a glance (docs/MANUFACTURING.md §9): what is being made and what it holds in work in progress, which orders
 * are late or ready to close, how each producer performs, and what recently closed orders really cost against the plan. */
/** Production in progress, producer performance and what closed runs really cost — the former Overview page, now part of
 * Production home (blueprint P1.8). */
export function ProductionOverview() {
  const say = useUiWords();
  const { can } = useCapabilities();
  const allowed = can("manufacturing.view");
  const q = useQuery({ queryKey: mfg.manufacturingKeys.overview(), queryFn: mfg.manufacturingOverview, enabled: allowed });

  if (!allowed) return null;
  const d = q.data;
  return (
    <div className="space-y-6 max-sm:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="ui-heading"><UiText>Production runs</UiText></h2>
        <Link href="/admin/manufacturing/production-orders"><Button size="sm" variant="outline">All production runs</Button></Link>
      </div>
      {q.isLoading && <Skeleton className="h-64 w-full" />}
      {q.isError && <Alert variant="danger" loadFailed title="The production overview couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>}
      {d && (
        <>
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Open orders" value={d.openOrders.toLocaleString(DISPLAY_LOCALE)} />
            {d.openWip !== null && <Stat label="In work in progress" value={formatPrice(d.openWip)} />}
            <Stat label="Late" value={d.open.filter((o) => o.overdue).length.toLocaleString(DISPLAY_LOCALE)} hint="Past the expected date with units outstanding" />
            <Stat label="Ready to close" value={d.open.filter((o) => o.readyToClose).length.toLocaleString(DISPLAY_LOCALE)} />
          </dl>

          <div className="flex flex-wrap gap-2" role="group" aria-label={say("Orders by status")}>
            {STATUS_ORDER.filter((s) => d.byStatus[s]).map((s) => (
              <Badge key={s} variant={MO_STATUS_BADGE[s]}>{upperFirst(say(MO_STATUS_LABEL[s]))} · {d.byStatus[s]}</Badge>
            ))}
          </div>

          <section className="space-y-2">
            <h2 className="ui-heading"><UiText>In production</UiText></h2>
            {d.open.length ? (
              <Card className="overflow-hidden p-0">
                <HScrollShadow>
                  <Table>
                    <TableHead>
                      <tr>
                        <TableHeaderCell>Order</TableHeaderCell>
                        <TableHeaderCell>Product · producer</TableHeaderCell>
                        <TableHeaderCell align="right">Accepted / planned</TableHeaderCell>
                        <TableHeaderCell>Expected</TableHeaderCell>
                        {d.canSeeCost && <TableHeaderCell align="right">In WIP</TableHeaderCell>}
                        <TableHeaderCell>Status</TableHeaderCell>
                      </tr>
                    </TableHead>
                    <tbody>
                      {d.open.map((o) => (
                        <TableRow key={o.id} data-testid="overview-open-row">
                          <TableCell className="whitespace-nowrap font-mono text-xs"><Link href={`/admin/manufacturing/production-orders/${o.id}`} className="underline-offset-4 hover:underline">{o.number}</Link></TableCell>
                          <TableCell className="min-w-48">{o.product.name}<span className="block text-xs text-fg-muted">{o.producer?.displayName ?? say("In-house")}</span></TableCell>
                          <TableCell align="right" className="whitespace-nowrap tabular-nums">{o.accepted.toLocaleString(DISPLAY_LOCALE)} / {o.planned.toLocaleString(DISPLAY_LOCALE)}</TableCell>
                          <TableCell className={o.overdue ? "whitespace-nowrap tabular-nums text-danger-fg" : "whitespace-nowrap tabular-nums"}><UiText>{o.expectedDate ?? "—"}{o.overdue ? " · late" : ""}</UiText></TableCell>
                          {d.canSeeCost && <TableCell align="right" className="tabular-nums">{o.wip === null ? "—" : formatPrice(o.wip)}</TableCell>}
                          <TableCell className="whitespace-nowrap"><Badge variant={MO_STATUS_BADGE[o.status]}>{upperFirst(say(MO_STATUS_LABEL[o.status]))}</Badge>{o.readyToClose && <span className="ml-2 text-xs text-success-fg"><UiText>ready to close</UiText></span>}</TableCell>
                        </TableRow>
                      ))}
                    </tbody>
                  </Table>
                </HScrollShadow>
              </Card>
            ) : (
              <EmptyState icon={Factory} title="Nothing in production" description="Approved production orders show here until they close." />
            )}
          </section>

          <section className="space-y-2">
            <h2 className="ui-heading"><UiText>Producers</UiText></h2>
            {d.producers.length ? (
              <Card className="overflow-hidden p-0">
                <HScrollShadow>
                  <Table>
                    <TableHead>
                      <tr>
                        <TableHeaderCell>Producer</TableHeaderCell>
                        <TableHeaderCell align="right">Orders</TableHeaderCell>
                        <TableHeaderCell align="right">Delivered</TableHeaderCell>
                        <TableHeaderCell align="right">Yield</TableHeaderCell>
                        <TableHeaderCell align="right">Rejected</TableHeaderCell>
                        <TableHeaderCell align="right">On time</TableHeaderCell>
                        {d.canSeeCost && <TableHeaderCell align="right">Final cost / unit</TableHeaderCell>}
                      </tr>
                    </TableHead>
                    <tbody>
                      {d.producers.map((p) => (
                        <TableRow key={p.producer?.id ?? "in-house"}>
                          <TableCell className="min-w-40">{p.producer?.displayName ?? say("In-house")}</TableCell>
                          <TableCell align="right" className="tabular-nums">{p.orders}</TableCell>
                          <TableCell align="right" className="tabular-nums">{p.delivered.toLocaleString(DISPLAY_LOCALE)}</TableCell>
                          <TableCell align="right" className="tabular-nums">{pct(p.yieldPct)}</TableCell>
                          <TableCell align="right" className="tabular-nums">{pct(p.rejectionPct)}</TableCell>
                          <TableCell align="right" className="tabular-nums">{pct(p.onTimePct)}</TableCell>
                          {d.canSeeCost && <TableCell align="right" className="tabular-nums">{p.finalUnitCost === null ? "—" : formatPrice(p.finalUnitCost)}</TableCell>}
                        </TableRow>
                      ))}
                    </tbody>
                  </Table>
                </HScrollShadow>
              </Card>
            ) : (
              <p className="text-sm text-fg-muted"><UiText>No production yet.</UiText></p>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="ui-heading"><UiText>Recently closed — planned against final</UiText></h2>
            {d.closed.length ? (
              <Card className="overflow-hidden p-0">
                <HScrollShadow>
                  <Table>
                    <TableHead>
                      <tr>
                        <TableHeaderCell>Order</TableHeaderCell>
                        <TableHeaderCell>Product</TableHeaderCell>
                        <TableHeaderCell align="right">Accepted</TableHeaderCell>
                        <TableHeaderCell align="right">Yield</TableHeaderCell>
                        {d.canSeeCost && <TableHeaderCell align="right">Planned / unit</TableHeaderCell>}
                        {d.canSeeCost && <TableHeaderCell align="right">Final / unit</TableHeaderCell>}
                        {d.canSeeCost && <TableHeaderCell align="right">Abnormal loss</TableHeaderCell>}
                      </tr>
                    </TableHead>
                    <tbody>
                      {d.closed.map((o) => {
                        const over = o.finalPerUnit !== null && o.plannedPerUnit !== null && o.finalPerUnit > o.plannedPerUnit;
                        return (
                          <TableRow key={o.id} data-testid="overview-closed-row">
                            <TableCell className="whitespace-nowrap font-mono text-xs"><Link href={`/admin/manufacturing/production-orders/${o.id}`} className="underline-offset-4 hover:underline">{o.number}</Link></TableCell>
                            <TableCell className="min-w-40">{o.product.name}<span className="block text-xs text-fg-muted">{o.producer?.displayName ?? say("In-house")}</span></TableCell>
                            <TableCell align="right" className="tabular-nums">{o.accepted.toLocaleString(DISPLAY_LOCALE)}</TableCell>
                            <TableCell align="right" className="tabular-nums">{pct(o.yieldPct)}</TableCell>
                            {d.canSeeCost && <TableCell align="right" className="tabular-nums">{o.plannedPerUnit === null ? "—" : formatPrice(o.plannedPerUnit)}</TableCell>}
                            {d.canSeeCost && <TableCell align="right" className={over ? "tabular-nums text-danger-fg" : "tabular-nums"}>{o.finalPerUnit === null ? "—" : formatPrice(o.finalPerUnit)}</TableCell>}
                            {d.canSeeCost && <TableCell align="right" className="tabular-nums">{o.abnormalLoss ? formatPrice(o.abnormalLoss) : "—"}</TableCell>}
                          </TableRow>
                        );
                      })}
                    </tbody>
                  </Table>
                </HScrollShadow>
              </Card>
            ) : (
              <p className="text-sm text-fg-muted"><UiText>No order has been closed yet — closing fixes an order&apos;s final cost.</UiText></p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-4">
      <dt className="text-sm text-fg-muted"><UiText>{label}</UiText></dt>
      <dd className="text-lg font-semibold tabular-nums text-fg">{value}</dd>
      {hint && <dd className="text-xs text-fg-muted"><UiText>{hint}</UiText></dd>}
    </Card>
  );
}
