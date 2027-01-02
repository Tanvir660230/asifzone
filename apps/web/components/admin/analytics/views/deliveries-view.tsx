"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/empty-state";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { useBiDateRange } from "@/components/admin/bi-date-range-context";
import * as analyticsApi from "@/lib/api/admin-analytics";
import type { DeliveryOutcomes, OutcomeRow } from "@/lib/api/admin-analytics";
import { formatBusinessDate, formatCount, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const pct = (r: number) => `${Math.round(r * 100)}%`;
const days = (d: number | null) => (d === null ? "—" : `${d.toFixed(1)}d`);

/** A group's refusal rate stands out when it's well above the store's own (and the group isn't tiny). */
function isHot(row: OutcomeRow, overall: number, minParcels: number) {
  return row.parcels >= minParcels && row.refused > 0 && row.refusalRate >= Math.max(overall * 2, overall + 0.1);
}

function Tile({ label, value, note, tone }: { label: string; value: string; note?: React.ReactNode; tone?: "danger" }) {
  return (
    <Card className="p-3.5 sm:p-4">
      <p className="flex items-center gap-2 text-sm font-medium text-fg-muted">
        {tone === "danger" && <span className="h-2 w-2 rounded-full bg-danger-solid" aria-hidden />}
        <UiText>{label}</UiText>
      </p>
      <p className="pt-1 text-xl font-semibold leading-tight tracking-tight tabular-nums text-fg sm:text-2xl"><UiText>{value}</UiText></p>
      {note && <p className="mt-1 text-xs text-fg-muted"><UiText>{note}</UiText></p>}
    </Card>
  );
}

/** Change of a rate between two periods, in percentage points. `goodWhenUp` picks the colour. */
function PointsChange({ now, before, goodWhenUp }: { now: number; before: number | null; goodWhenUp: boolean }) {
  if (before === null) return <span><UiText>no earlier period to compare</UiText></span>;
  const pts = Math.round((now - before) * 100);
  if (Math.abs(pts) < 2) return <span><UiText>about the same as the period before</UiText></span>;
  const good = goodWhenUp ? pts > 0 : pts < 0;
  return (
    <span>
      <span className={cn("font-semibold", good ? "text-success-fg" : "text-danger-fg")}>
        <UiText>{pts > 0 ? "+" : "−"}{Math.abs(pts)} pts</UiText>
      </span>{" "}
      <UiText>vs the period before</UiText>
    </span>
  );
}

/** Success per week as bars, refusals stacked on top — the trend at a glance. */
function WeeklyBars({ weeks }: { weeks: DeliveryOutcomes["weekly"] }) {
  const t = useUiWords();
  const week = (w: DeliveryOutcomes["weekly"][number]) => `${t(`Week of ${formatBusinessDate(w.week)}`)}: ${t(`${w.parcels} parcels · ${pct(w.successRate)} delivered · ${w.refused} refused`)}`;
  if (weeks.length === 0) return <p className="py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>No parcels finished in this period.</UiText></p>;
  const max = Math.max(...weeks.map((w) => w.parcels));
  return (
    <figure>
      <figcaption className="sr-only">
        <UiText>Parcels finished per week</UiText>: {weeks.map(week).join("; ")}
      </figcaption>
      <div aria-hidden className="flex h-36 items-end gap-1.5">
        {weeks.map((w) => (
          <div key={w.week} className="flex h-full flex-1 flex-col justify-end" title={week(w)}>
            <div className="w-full rounded-t-[3px] bg-danger-400" style={{ height: `${(w.refused / max) * 100}%` }} />
            <div className="w-full bg-warning-200" style={{ height: `${(w.partial / max) * 100}%` }} />
            <div className="w-full rounded-b-[2px] bg-success-solid" style={{ height: `${(w.delivered / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex gap-1.5 text-xs tabular-nums text-fg-muted">
        {weeks.map((w, i) => (
          <span key={w.week} className="flex-1 truncate text-center">
            {i % Math.ceil(weeks.length / 6) === 0 ? formatBusinessDate(w.week) : ""}
          </span>
        ))}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-success-solid" aria-hidden /> <UiText>Delivered</UiText>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-warning-200" aria-hidden /> <UiText>Part delivered</UiText>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-danger-400" aria-hidden /> <UiText>Refused / returned</UiText>
        </span>
      </p>
    </figure>
  );
}

/** One breakdown as a table: parcels, refused %, days to deliver; unusually high refusal is flagged. Three numeric
 * columns so it fits a half-width card. */
function OutcomeTable({ title, rows, overall, minParcels, showDays = true, note }: { title: string; rows: OutcomeRow[]; overall: number; minParcels: number; showDays?: boolean; note?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle><UiText>{title}</UiText></CardTitle>
      </CardHeader>
      <CardContent>
        <TableContainer className="max-h-[26rem] overflow-auto">
          <Table>
            <caption className="sr-only"><UiText>{title}</UiText></caption>
            <TableHead className="sticky top-0 z-[1] bg-surface">
              <tr>
                <TableHeaderCell>Name</TableHeaderCell>
                <TableHeaderCell align="right">Parcels</TableHeaderCell>
                <TableHeaderCell align="right">Refused</TableHeaderCell>
                {showDays && <TableHeaderCell align="right">Days</TableHeaderCell>}
              </tr>
            </TableHead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={showDays ? 4 : 3} className="px-4 py-6 text-center text-sm text-fg-muted max-sm:py-5">
                    <UiText>Not enough finished parcels yet.</UiText>
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const hot = isHot(r, overall, minParcels);
                  return (
                    <TableRow key={r.key}>
                      <TableCell className="min-w-[8rem] font-medium text-fg">
                        {r.key}
                      </TableCell>
                      <TableCell align="right">{formatCount(r.parcels)}</TableCell>
                      <TableCell align="right" className={cn(hot && "font-semibold text-danger-fg")}>
                        {hot && <span className="sr-only"><UiText>High:</UiText> </span>}
                        {pct(r.refusalRate)}
                      </TableCell>
                      {showDays && <TableCell align="right"><UiText>{days(r.avgDaysToDeliver)}</UiText></TableCell>}
                    </TableRow>
                  );
                })
              )}
            </tbody>
          </Table>
        </TableContainer>
        {note && <p className="mt-3 text-xs text-fg-muted"><UiText>{note}</UiText></p>}
      </CardContent>
    </Card>
  );
}

/** A small "who refuses more" card: each group's refusal rate as a bar against the store's own rate. */
function RefusalBars({ title, rows, overall }: { title: string; rows: OutcomeRow[]; overall: number }) {
  const t = useUiWords();
  const max = Math.max(overall, ...rows.map((r) => r.refusalRate), 0.01);
  return (
    <Card>
      <CardHeader>
        <CardTitle><UiText>{title}</UiText></CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>No parcels finished in this period.</UiText></p>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-fg"><UiText>{r.key}</UiText></span>
                  <span className="shrink-0 tabular-nums text-fg-muted">
                    <UiText><span className={cn("font-semibold", r.refusalRate > overall * 1.5 && r.refused > 0 ? "text-danger-fg" : "text-fg")}>{pct(r.refusalRate)}</span> refused</UiText> · {formatCount(r.parcels)}
                  </span>
                </div>
                <div className="relative mt-1.5 h-1.5 overflow-hidden rounded-full bg-accent/[0.06]">
                  <div className="h-full rounded-full bg-danger-400" style={{ width: `${(r.refusalRate / max) * 100}%` }} />
                  <div className="absolute inset-y-0 w-[2px] bg-accent/50" style={{ left: `${(overall / max) * 100}%` }} title={t("Store average")} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-fg-muted"><UiText>The dark tick is the store&apos;s average refusal rate ({pct(overall)}).</UiText></p>
      </CardContent>
    </Card>
  );
}

function RepeatRefusers({ list }: { list: DeliveryOutcomes["repeatRefusers"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle><UiText>Customers who refused twice or more</UiText></CardTitle>
      </CardHeader>
      <CardContent>
        {list.length === 0 ? (
          <p className="py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>No customer refused more than one parcel in this period.</UiText></p>
        ) : (
          <TableContainer>
            <Table>
              <caption className="sr-only"><UiText>Customers who refused two or more parcels</UiText></caption>
              <TableHead>
                <tr>
                  <TableHeaderCell>Customer</TableHeaderCell>
                  <TableHeaderCell align="right">Refused</TableHeaderCell>
                  <TableHeaderCell align="right">Delivered</TableHeaderCell>
                  <TableHeaderCell align="right">COD lost</TableHeaderCell>
                </tr>
              </TableHead>
              <tbody>
                {list.map((r) => (
                  <TableRow key={r.phone}>
                    <TableCell>
                      <Link href={`/admin/orders/${r.lastOrderId}`} className="font-medium text-fg hover:underline">
                        {r.name}
                      </Link>
                      <span className="block text-xs tabular-nums text-fg-muted">{r.phone}</span>
                    </TableCell>
                    <TableCell align="right" className="font-semibold text-danger-fg">
                      {formatCount(r.refused)}
                    </TableCell>
                    <TableCell align="right">{formatCount(r.delivered)}</TableCell>
                    <TableCell align="right">{formatPrice(r.refusedCodValue)}</TableCell>
                  </TableRow>
                ))}
              </tbody>
            </Table>
          </TableContainer>
        )}
      </CardContent>
    </Card>
  );
}

/** Delivery outcomes for the report period: how many parcels arrived, and where refusals cluster. */
export default function DeliveriesView() {
  const { range } = useBiDateRange();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["delivery-outcomes", range.from.toISOString(), range.to.toISOString()],
    queryFn: () => analyticsApi.getDeliveryOutcomes(range.from, range.to),
  });

  if (isError) return <ErrorState description="Delivery figures didn't load." onRetry={() => void refetch()} />;
  if (isLoading || !data) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-accent/[0.04]" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl bg-accent/[0.04]" />
      </div>
    );
  }

  const t = data.totals;
  const prev = data.previous && data.previous.parcels > 0 ? data.previous : null;
  const overall = t.refusalRate;

  return (
    <div className="space-y-6 max-sm:space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Tile
          label="Delivered in full"
          value={t.parcels ? pct(t.successRate) : "—"}
          note={t.parcels ? <PointsChange now={t.successRate} before={prev?.successRate ?? null} goodWhenUp /> : "No parcels finished yet"}
        />
        <Tile
          label="Refused / returned"
          value={formatCount(t.refused)}
          tone={t.refused > 0 ? "danger" : undefined}
          note={t.refused > 0 ? `${formatPrice(t.refusedCodValue)} of COD came back · ${pct(t.refusalRate)}` : "None in this period"}
        />
        <Tile label="Part delivered" value={formatCount(t.partial)} note={t.parcels ? `${pct(t.partial / t.parcels)} of parcels` : undefined} />
        <Tile label="Days to deliver" value={days(t.avgDaysToDeliver)} note={`From booking, over ${formatCount(t.delivered)} delivered parcels`} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 max-sm:gap-4">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle><UiText>Week by week</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <WeeklyBars weeks={data.weekly} />
          </CardContent>
        </Card>
        <RefusalBars title="By order value" rows={data.byValue} overall={overall} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <OutcomeTable
          title="By district"
          rows={data.byDistrict}
          overall={overall}
          minParcels={data.minParcels}
          note={`Districts with at least ${data.minParcels} finished parcels. Red = refused at least twice the store's rate.`}
        />
        <OutcomeTable title="By product" rows={data.byProduct} overall={overall} minParcels={data.minParcels} showDays={false} note="An order with several products counts for each." />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 max-sm:gap-4">
        <RefusalBars title="By where the customer came from" rows={data.byChannel} overall={overall} />
        <RefusalBars title="New or returning customer" rows={data.byCustomer} overall={overall} />
        <RefusalBars title="By division" rows={data.byDivision} overall={overall} />
      </div>

      <RepeatRefusers list={data.repeatRefusers} />

      <p className="text-xs text-fg-muted">
        <UiText>A parcel counts in the period it finished: delivered, part delivered, or refused (the courier cancelled it after booking, or it
        came back). A delivered parcel the customer returns later stays a delivery.</UiText>
      </p>
    </div>
  );
}
