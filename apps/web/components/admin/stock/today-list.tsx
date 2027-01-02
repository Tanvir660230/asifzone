"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardCheck, ClipboardList, Droplets, PackageX, ShoppingBag, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { StockActivity, StockToday } from "@/lib/api/stock-smart";
import { formatBookDate, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { num, spacedUnit } from "./stock-shared";
import { UiText } from "@/components/ui/ui-text";

/**
 * Today on the stock page (docs/STOCK_HUB.md §7): only what needs doing — bottles to fill, items to reorder, this week's
 * count, count losses to approve — each with the one action that does it. Nothing to do reads "All caught up".
 */

type Tone = "info" | "warning" | "success" | "danger";
const TONE: Record<Tone, string> = {
  info: "bg-info-100 text-info-fg",
  warning: "bg-warning-100 text-warning-fg",
  success: "bg-success-100 text-success-fg",
  danger: "bg-danger-100 text-danger-fg",
};

function Task({ icon: Icon, tone, title, detail, chips, action, testId }: { icon: typeof Droplets; tone: Tone; title: ReactNode; detail?: ReactNode; chips?: ReactNode; action?: ReactNode; testId: string }) {
  return (
    <li data-testid={testId} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-3 px-4 py-4 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:items-center sm:px-5">
      <span className={cn("grid h-10 w-10 place-items-center rounded-xl", TONE[tone])} aria-hidden="true"><Icon className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="text-base font-semibold text-fg"><UiText>{title}</UiText></p>
        {detail && <p className="mt-0.5 text-sm text-fg-muted"><UiText>{detail}</UiText></p>}
        {chips && <div className="mt-2 flex flex-wrap gap-1.5">{chips}</div>}
      </div>
      {action && <div className="col-start-2 sm:col-start-auto">{action}</div>}
    </li>
  );
}

const Chip = ({ children, tone }: { children: ReactNode; tone?: "warning" }) => (
  <span className={cn("rounded-full px-2.5 py-0.5 text-xs tabular-nums", tone === "warning" ? "bg-warning-100 text-warning-fg" : "bg-accent/[0.05] text-fg")}>{children}</span>
);

function chipsOf<T>(rows: T[], render: (r: T) => ReactNode, max = 3) {
  return (
    <>
      {rows.slice(0, max).map(render)}
      {rows.length > max && <Chip><UiText>+{rows.length - max} more</UiText></Chip>}
    </>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const REASON: Record<string, string> = { DAMAGED: "damaged", LOST: "lost", SAMPLE: "given as samples", COUNT_FIX: "a miscount" };

export interface TodayActions {
  onFill?: () => void;
  onReorder?: () => void;
  onCount?: () => void;
  onApproval?: (id: string) => void;
  onRetryFill?: (id: string) => void;
}

export function TodayList({ data, done, isLoading, isError, onRetry, actions }: { data: StockToday | undefined; done?: StockActivity["today"]; isLoading: boolean; isError: boolean; onRetry: () => void; actions: TodayActions }) {
  const tasks = data ? (data.openCounts?.length ? 1 : 0) + (data.expiring?.length ? 1 : 0) + (data.shrinkage?.length ? 1 : 0) + (data.waiting ? 1 : 0) + (data.fill ? 1 : 0) + (data.reorder ? 1 : 0) + (data.count ? 1 : 0) + data.approvals.length + data.fillProblems.length : 0;
  const doneRows = doneRowsOf(done);
  return (
    <section aria-labelledby="stock-today" className="space-y-3" data-testid="stock-today">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="stock-today" className="ui-heading"><UiText>Today</UiText></h2>
        {data && (tasks > 0 || doneRows.length > 0) && <p className="text-sm tabular-nums text-fg-muted" data-testid="today-progress"><UiText>{[doneRows.length ? `${num(doneRows.length)} done` : null, tasks ? `${plural(tasks, "thing")} to do` : null].filter(Boolean).join(" · ")}</UiText></p>}
      </div>
      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="space-y-4 p-5" aria-busy="true" aria-label="Loading today's tasks">
            {[0, 1].map((k) => <div key={k} className="flex gap-3"><Skeleton className="h-10 w-10 rounded-xl" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div></div>)}
          </div>
        ) : isError ? (
          <p className="px-5 py-4 text-sm text-fg-muted"><UiText>Today&apos;s tasks couldn&apos;t be loaded.</UiText> <button type="button" onClick={onRetry} className="font-medium text-fg underline underline-offset-4"><UiText>Try again</UiText></button></p>
        ) : !data || tasks === 0 ? (
          <ul className="divide-y divide-line-subtle">
            <Task testId="today-clear" icon={CheckCircle2} tone="success" title="All caught up" detail="Nothing to fill, reorder, count or approve right now." />
            {doneRows.map((d) => <DoneRow key={d} text={d} />)}
          </ul>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {/* First: customers waiting — bought items sold past the shelf (a jacket, a cap); buying them sends the orders */}
            {data.waiting && (
              <Task
                testId="today-waiting"
                icon={PackageX}
                tone="danger"
                title={`${plural(data.waiting.orders, "order")} waiting for stock`}
                detail={`${plural(data.waiting.pieces, "piece")} sold past the shelf — buy or receive them to send these orders`}
                chips={chipsOf(data.waiting.lines, (l) => <Chip key={l.variantId} tone="warning">{l.name} × {num(l.owed)}</Chip>, 4)}
                action={actions.onReorder && <Button onClick={actions.onReorder} data-testid="today-waiting-buy">Buy</Button>}
              />
            )}
            {(data.openCounts?.length ?? 0) > 0 && (
              <Task
                testId="today-open-count"
                icon={ClipboardList}
                tone="info"
                title={data.openCounts.length === 1 ? `Finish the count: ${data.openCounts[0]!.name}` : `Finish ${plural(data.openCounts.length, "count")}`}
                detail="Stock and the books catch up when a count is made final"
                chips={chipsOf(data.openCounts, (c) => <Link key={c.id} href={`/admin/stock/count/${c.id}`} className="rounded-full bg-info-100 px-2.5 py-0.5 text-xs font-medium tabular-nums text-info-fg hover:bg-info-200" data-testid="today-open-count-continue">{c.name} · {num(c.counted)}/{num(c.lines)}</Link>)}
              />
            )}
            {data.expiring?.length > 0 && (
              <Task
                testId="today-expiring"
                icon={CalendarClock}
                tone="warning"
                title={`${plural(data.expiring.reduce((s, e) => s + e.left, 0), "piece")} expire${data.expiring.some((e) => e.daysLeft < 0) ? " or have expired" : ""} within 30 days`}
                detail="Sell, move or write them off before they go to waste"
                chips={chipsOf(data.expiring, (e) => <Chip key={`${e.variantId}-${e.expiresOn}`} tone="warning">{e.name} × {num(e.left)} · {e.daysLeft < 0 ? "expired" : e.daysLeft === 0 ? "today" : `${num(e.daysLeft)} d`}</Chip>)}
              />
            )}
            {data.shrinkage?.length > 0 && (
              <Task
                testId="today-shrinkage"
                icon={TrendingDown}
                tone="danger"
                title={`${plural(data.shrinkage.length, "item")} keep${data.shrinkage.length === 1 ? "s" : ""} coming up short`}
                detail={(() => {
                  const value = data.shrinkage.reduce((s, x) => s + (x.value ?? 0), 0);
                  return `Short at two of the last three counts · ${plural(data.shrinkage.reduce((s, x) => s + x.unitsLost, 0), "piece")} gone in 90 days${value > 0 ? ` · ${formatPrice(value)}` : ""}`;
                })()}
                chips={chipsOf(data.shrinkage, (x) => <Chip key={x.variantId}>{x.name} −{num(x.unitsLost)}</Chip>)}
              />
            )}
            {data.fill && (
              <Task
                testId="today-fill"
                icon={Droplets}
                tone="info"
                title={`Fill ${plural(data.fill.bottles, "bottle")} for ${plural(data.fill.orders, "order")}`}
                detail={data.fill.short.length
                  ? <span className="text-warning-fg">Not enough {data.fill.short.map((s) => `${s.name} (need ${num(s.need)} ${spacedUnit(s.unit)}, have ${num(s.have)})`).join(", ")}</span>
                  : "Everything needed is in stock"}
                chips={chipsOf(data.fill.lines, (l) => <Chip key={l.variantId}>{l.name} × {num(l.owed)}</Chip>)}
                action={actions.onFill && <Button onClick={actions.onFill} data-testid="today-fill-open">Mark filled</Button>}
              />
            )}
            {data.fillProblems.map((p) => (
              <Task
                key={p.id}
                testId="today-fill-problem"
                icon={AlertTriangle}
                tone="danger"
                title={`${plural(p.units, "booked bottle")} couldn't be recorded as filled`}
                detail={`${p.orderNumber} · ${p.name}: ${p.reason}${p.partial ? " Use Try again so it finishes — don't record these bottles again by hand." : ""}`}
                action={actions.onRetryFill && <Button variant="outline" onClick={() => actions.onRetryFill!(p.id)} data-testid="today-fill-retry">Try again</Button>}
              />
            ))}
            {data.reorder && (
              <Task
                testId="today-reorder"
                icon={ShoppingBag}
                tone="warning"
                title={`Reorder ${plural(data.reorder.items.length, "item")}${data.reorder.suppliers > 1 ? ` from ${num(data.reorder.suppliers)} suppliers` : ""}`}
                detail={orderByWords(data.reorder.items[0]!.orderBy, data.today)}
                chips={chipsOf(byProduct(data.reorder.items), (g) => <Chip key={g.productName} tone="warning"><UiText>{g.words}</UiText></Chip>)}
                action={actions.onReorder && <Button variant="outline" onClick={actions.onReorder} data-testid="today-reorder-open">Review</Button>}
              />
            )}
            {data.count && (
              <Task
                testId="today-count"
                icon={ClipboardCheck}
                tone="success"
                title={`This week's count: ${plural(data.count.due.length, "item")}`}
                detail={`About ${plural(data.count.minutes, "minute")} · the items you use most come up most often`}
                chips={chipsOf(data.count.due, (d) => <Chip key={d.variantId}>{d.name}</Chip>)}
                action={actions.onCount && <Button variant="outline" onClick={actions.onCount} data-testid="today-count-open">Start</Button>}
              />
            )}
            {data.approvals.map((a) => (
              <Task
                key={a.id}
                testId="today-approval"
                icon={AlertTriangle}
                tone="danger"
                title={a.value !== null ? `Approve a loss of ${formatPrice(a.value)}` : "Approve a count loss"}
                detail={`${a.name}: ${num(-a.difference)} short, ${REASON[a.reason] ?? a.reason.toLowerCase()}${a.requestedBy ? ` · counted by ${a.requestedBy}` : ""} on ${formatBookDate(a.countedOn)}`}
                action={actions.onApproval && <Button variant="outline" onClick={() => actions.onApproval!(a.id)} data-testid="today-approval-open">Review</Button>}
              />
            ))}
            {doneRows.map((d) => <DoneRow key={d} text={d} />)}
          </ul>
        )}
      </Card>
      {data && (
        <p className="text-xs text-fg-muted" data-testid="today-last-full-count">
          <UiText>{data.lastFullCount
            ? `Last full count: ${formatBookDate(data.lastFullCount.date)} · ${plural(data.lastFullCount.items, "item")}${data.lastFullCount.by ? ` · by ${data.lastFullCount.by}` : ""}`
            : "No full count recorded yet — when you count everything in the shop, tick “This is everything I have”."}</UiText>
        </p>
      )}
    </section>
  );
}

/** What was already done today, from the activity: ticked, quieter than what is still to do. */
function doneRowsOf(done: StockActivity["today"] | undefined): string[] {
  if (!done) return [];
  return [
    done.bottlesFilled ? `Filled ${plural(done.bottlesFilled, "bottle")}` : null,
    done.purchases ? `Received ${plural(done.purchases, "purchase")}` : null,
    done.counts ? (done.counts === 1 ? "Counted once" : `Counted ${num(done.counts)} times`) : null,
    done.decisions ? `Decided ${plural(done.decisions, "count loss", "count losses")}` : null,
  ].filter((x): x is string => Boolean(x));
}

function DoneRow({ text }: { text: string }) {
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 text-sm text-fg-muted sm:px-5" data-testid="today-done">
      <span className="grid h-10 w-10 place-items-center" aria-hidden="true"><CheckCircle2 className="h-5 w-5 text-success-fg" /></span>
      <span><span className="sr-only"><UiText>Done:</UiText> </span><UiText>{text}</UiText></span>
    </li>
  );
}

type ReorderRow = NonNullable<StockToday["reorder"]>["items"][number];

/** Sizes of one product in one chip: "Premium Pakistani Cap - Black A · 3 sizes out", "Empty attar bottle 12 ml · 9 days left". */
function byProduct(rows: ReorderRow[]): Array<{ productName: string; words: string }> {
  const groups = new Map<string, ReorderRow[]>();
  for (const r of rows) groups.set(r.productName, [...(groups.get(r.productName) ?? []), r]);
  return [...groups.entries()].map(([productName, rs]) => {
    const out = rs.filter((r) => r.status === "OUT" || r.daysLeft === 0).length;
    if (rs.length === 1) {
      const r = rs[0]!;
      return { productName, words: `${r.name} · ${out ? "out" : r.daysLeft === null ? "low" : `${plural(r.daysLeft, "day")} left`}` };
    }
    const soonest = Math.min(...rs.map((r) => r.daysLeft ?? Infinity));
    return { productName, words: `${productName} · ${out ? `${plural(out, "size")} out` : Number.isFinite(soonest) ? `${plural(rs.length, "size")}, ${plural(soonest, "day")} left` : `${plural(rs.length, "size")} low`}` };
  });
}

function orderByWords(orderBy: string, today: string): string {
  if (orderBy <= today) return "Order today so it arrives before you run out";
  return `Order by ${formatBookDate(orderBy)} so it arrives before you run out`;
}
