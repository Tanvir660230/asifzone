"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeftRight, CalendarCheck, CheckCircle2, ChevronRight, FileText, Plus, Receipt, type LucideIcon } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/api-client";
import { alertKeys, getFinanceAlerts, type FinanceAlert } from "@/lib/api/finance";
import * as booksApi from "@/lib/api/finance-books";
import type { OwnerHome as Home, OwnerMonth } from "@/lib/api/finance-books";
import { formatPrice as formatExact } from "@/lib/format";
import { useCapabilities } from "@/hooks/use-capability";
import { cn } from "@/lib/utils";
import { QuickAdd, type QuickAddKind } from "./quick-add";
import { useCreateParam } from "@/hooks/use-create-param";
import { UiText } from "@/components/ui/ui-text";

const monthName = (key: string, opts: Intl.DateTimeFormatOptions = { month: "long" }) => new Date(`${key}-01T00:00:00`).toLocaleDateString("en-GB", opts);
const lastMonths = (today: string, n: number) => {
  const out: string[] = [];
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00`);
  for (let i = 0; i < n; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
};
/** Whole taka on this page — the detail pages show the paisa. */
const formatPrice = (v: number) => formatExact(Math.round(v));
const signed = (v: number) => (v < 0 ? `−${formatPrice(-v)}` : formatPrice(v));

type Adding = { kind?: QuickAddKind; partnerId?: string };

/**
 * The owner's home (docs/FINANCE_OWNER_HOME.md), in the Money "Liquid Glass" look (owner, 2026-10-31): the month on one
 * titanium card, the everyday entries as round keys (one tap each); since 2026-12-24 the cash position leads, then what needs
 * doing and who is owed what. One call, plain words, every figure linking to the page behind it.
 */
export function OwnerHome() {
  const [month, setMonth] = useState<string | undefined>(undefined);
  const [adding, setAdding] = useState<Adding | null>(null);
  // The Create menu's "I paid a supplier" opens the payment here (?new=pay-supplier).
  useCreateParam("pay-supplier", () => setAdding({ kind: "PAY_SUPPLIER" }));
  const q = useQuery({ queryKey: booksApi.ownerHomeKey(month), queryFn: () => booksApi.getOwnerHome(month) });
  // The same alerts as Home's work queue (shared cache with the sidebar badge): a critical one must never sit behind
  // "Nothing needs you right now".
  const alerts = useQuery({ queryKey: alertKeys.all, queryFn: getFinanceAlerts });
  const critical = alerts.data?.alerts.filter((a) => a.severity === "critical") ?? [];
  const d = q.data;
  const current = !month || (d ? month === d.today.slice(0, 7) : false);
  const stockGain = current ? alerts.data?.alerts.find((a) => a.key === "inventory.gains" && (a.amount ?? 0) > 0) : undefined;
  // Before the books are set up there is nothing to add up: say so and lead to the page that starts them, instead of a
  // technical error ("No account is mapped to …").
  const errorCode = (q.error as { details?: { code?: string } } | null)?.details?.code;
  const notStarted = q.isError && (errorCode === "MAPPING_MISSING" || errorCode === "BOOKS_NOT_STARTED" || alerts.data?.alerts.some((a) => a.key === "books.not_started"));
  // With figures on the page but the books not started, the blocker leads as one slim row instead of sitting last under
  // "Needs you" (ChatGPT consultation 6).
  const booksBlocker = d ? critical.find((a) => a.key === "books.not_started") : undefined;

  return (
    <div className="space-y-7" data-testid="owner-home">
      {/* Month and New only once there are figures: New opens a sheet that needs them, so before the books start it
          would be a dead button alone on its row. */}
      {d && (
        <div className="flex items-center justify-between gap-3">
          <Select aria-label="Month" className="min-w-0 flex-1 sm:w-auto sm:flex-none" value={month ?? d.month.month} onChange={(e) => setMonth(e.target.value)}>
            {lastMonths(d.today, 6).map((m, i) => <option key={m} value={m}><UiText>{i === 0 ? `This month (${monthName(m)})` : monthName(m, { month: "long", year: "numeric" })}</UiText></option>)}
          </Select>
          <Button size="sm" className="shrink-0 rounded-full" onClick={() => setAdding({})} data-testid="owner-add"><Plus className="h-4 w-4" /> New</Button>
        </div>
      )}

      {notStarted && (
        <div className="ui-card p-6 text-center max-sm:px-4 max-sm:py-5" data-testid="owner-home-not-started">
          <CalendarCheck className="mx-auto h-8 w-8 text-fg-muted" aria-hidden="true" />
          <h2 className="ui-heading mt-3"><UiText>Your books haven&apos;t started yet</UiText></h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-fg-muted"><UiText>Choose the day your books start and what you had that day. From then on every sale, cost and payment is added up here by itself.</UiText></p>
          <Link href="/admin/finance/opening" className={buttonVariants({ className: "mt-4 rounded-full" })} data-testid="owner-home-start">
            <UiText>Start the books</UiText>
          </Link>
        </div>
      )}

      {q.isError && !notStarted && <Alert variant="danger" loadFailed title="Couldn't load your numbers" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "Try again in a moment.")}</Alert>}

      {!d && !q.isError && <HomeSkeleton />}

      {booksBlocker && (
        <Alert
          variant="danger"
          title="The books haven't started"
          action={<Link href={booksBlocker.href} className={buttonVariants({ size: "sm", className: "rounded-full" })} data-testid="owner-books-blocker-start"><UiText>Start the books</UiText></Link>}
        >
          <span data-testid="owner-books-blocker" className="max-sm:sr-only"><UiText>Profit and full accounts are worked out from the day you start them.</UiText></span>
        </Alert>
      )}

      {/* Cash position first, then how the month went (ChatGPT consultation 6): the owner opens this page to know what
          money there is and where, before profit. */}
      {d && (
        <>
          <CashPosition money={d.money} />
          <ActionKeys onAdd={setAdding} />
          <MonthCard month={d.month} last={d.lastMonth} current={current} stockGain={stockGain} trend={d.trend} />
          <div className="grid gap-7 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <Todo items={d.todo} critical={critical.filter((a) => a.key !== "books.not_started")} onPay={(partnerId) => setAdding({ kind: "PAY_PARTNER", partnerId })} />
            {d.people && (d.people.owner || d.people.partners.length > 0) && <People people={d.people} onAdd={setAdding} />}
          </div>
        </>
      )}

      {adding && d && <QuickAdd home={d} initial={adding.kind} partnerId={adding.partnerId} onClose={() => setAdding(null)} />}
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="space-y-7" aria-busy="true" aria-label="Loading your numbers">
      <Skeleton className="h-64 w-full rounded-3xl" />
      <div className="flex gap-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14 w-14 rounded-full" />)}</div>
      <div className="grid gap-7 lg:grid-cols-2"><Skeleton className="h-40 w-full rounded-2xl" /><Skeleton className="h-40 w-full rounded-2xl" /></div>
    </div>
  );
}

// ── how the month went: the titanium card ───────────────────────────────────────────────────────────────────────────

/** Where each taka of sales went. */
const SHARES: Array<{ key: keyof Pick<OwnerMonth, "goods" | "delivery" | "ads" | "other">; label: string; color: string; href: string }> = [
  { key: "goods", label: "Goods", color: "bg-ink-700", href: "/admin/finance/profit" },
  { key: "delivery", label: "Delivery", color: "bg-ink-500", href: "/admin/finance/courier" },
  { key: "ads", label: "Ads", color: "bg-ink-400", href: "/admin/finance/ads" },
  { key: "other", label: "Other costs", color: "bg-line-strong", href: "/admin/finance/expenses" },
];

/**
 * Six months of profit as small bars under the month (design wave D13): whether this month is the usual or an outlier,
 * without opening Reports. Bars grow up for profit and down for a loss from one line; the month in progress is lighter.
 */
function ProfitTrend({ trend: all, current }: { trend: NonNullable<Home["trend"]>; current: boolean }) {
  // Months before the books had any figures (books started part-way through the six) are left out, not drawn as gaps.
  const start = all.findIndex((t) => t.sales !== 0 || t.profit !== 0);
  const trend = start < 0 ? [] : all.slice(start);
  if (trend.length < 2) return null;
  const max = Math.max(...trend.map((t) => Math.abs(t.profit)), 1);
  const anyLoss = trend.some((t) => t.profit < 0);
  const anyProfit = trend.some((t) => t.profit > 0);
  const half = anyLoss && anyProfit;
  const H = 56;
  const scale = (v: number) => Math.max(2, Math.round((Math.abs(v) / max) * (half ? H / 2 : H)));
  return (
    <div className="mt-6 border-t border-line-subtle pt-4" data-testid="owner-profit-trend">
      <p className="text-sm font-medium text-fg"><UiText>Profit, last {trend.length} months</UiText></p>
      <ul className="sr-only">
        {trend.map((t) => (
          <li key={t.month}>
            <UiText>{monthName(t.month, { month: "long", year: "numeric" })}: {t.profit < 0 ? `loss ${formatPrice(-t.profit)}` : `profit ${formatPrice(t.profit)}`} from {formatPrice(t.sales)} in sales</UiText>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${trend.length}, minmax(0, 1fr))` }} aria-hidden="true">
        {trend.map((t, i) => {
          const live = current && i === trend.length - 1;
          const tone = t.profit < 0 ? "bg-danger-solid" : "bg-success-solid";
          return (
            <div key={t.month} className="flex flex-col items-center" title={`${monthName(t.month, { month: "short", year: "numeric" })}: ${t.profit < 0 ? "−" : ""}${formatPrice(Math.abs(t.profit))}`}>
              <div className="flex w-full max-w-10 flex-col" style={{ height: H }}>
                <div className="flex flex-1 items-end">{t.profit > 0 && <span className={cn("w-full rounded-t-md", tone, live && "opacity-50")} style={{ height: scale(t.profit) }} />}</div>
                {half && <span className="h-px w-full bg-line" />}
                <div className={cn("flex items-start", half ? "flex-1" : "h-0")}>{t.profit < 0 && <span className={cn("w-full rounded-b-md", tone, live && "opacity-50")} style={{ height: scale(t.profit) }} />}</div>
              </div>
              <span className="mt-1.5 text-xs text-fg-muted">{monthName(t.month, { month: "short" })}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MonthCard({ month, last, current, stockGain, trend }: { month: OwnerMonth; last: OwnerMonth; current: boolean; stockGain?: FinanceAlert; trend?: Home["trend"] }) {
  const loss = month.profit < 0;
  const base = month.sales > 0 ? month.sales : 0;
  const per100 = (v: number) => (base ? Math.round((Math.max(0, v) / base) * 100) : 0);
  const profitPer100 = base ? Math.round((month.profit / base) * 100) : 0;
  const label = current ? `${monthName(month.month)} so far` : monthName(month.month, { month: "long", year: "numeric" });

  return (
    <section className="liquid-pass p-5 sm:p-6" aria-label={`${label}: ${loss ? "loss" : "profit"}`} data-testid="owner-month">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-end max-sm:gap-4">
        <div>
          <p className="text-base font-medium text-fg-muted"><UiText>{label}</UiText></p>
          <p className={cn("mt-1 text-figure-md font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-figure-lg", loss ? "text-danger-fg" : "text-fg")}>
            {loss ? `−${formatPrice(-month.profit)}` : formatPrice(month.profit)}
          </p>
          <p className="mt-2 text-base text-fg-muted">
            <UiText>{loss ? "loss" : "profit"} from <span className="font-medium text-fg tabular-nums">{formatPrice(month.sales)}</span> in sales</UiText>
          </p>
          {last.sales > 0 && (
            <p className="mt-0.5 text-sm text-fg-muted"><UiText>Last month <span className="tabular-nums">{formatPrice(Math.abs(last.profit))}</span> {last.profit < 0 ? "loss" : "profit"}</UiText></p>
          )}
        </div>

        {base > 0 ? (
          <div>
            <p className="text-sm font-medium text-fg"><UiText>Every {formatPrice(100)} you sold</UiText></p>
            <div className="mt-3 flex h-2.5 w-full gap-[3px] overflow-hidden rounded-full" aria-hidden="true">
              {SHARES.map((s) => per100(month[s.key]) > 0 && <span key={s.key} className={cn("rounded-full", s.color)} style={{ width: `${per100(month[s.key])}%` }} />)}
              {!loss && profitPer100 > 0 && <span className="rounded-full bg-success-solid" style={{ width: `${profitPer100}%` }} />}
            </div>
            <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
              {SHARES.map((s) => (
                <li key={s.key}>
                  <Link href={s.href} className="flex min-h-11 items-center gap-2 rounded-lg text-sm hover:text-accent">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", s.color)} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-fg-muted"><UiText>{s.label}</UiText></span>
                    <span className="tabular-nums text-fg">{formatPrice(per100(month[s.key]))}</span>
                  </Link>
                </li>
              ))}
              <li className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", loss ? "bg-danger-solid" : "bg-success-solid")} aria-hidden="true" />
                <span className="flex-1 text-fg"><UiText>{loss ? "Lost" : "You keep"}</UiText></span>
                <span className={cn("tabular-nums", loss ? "text-danger-fg" : "text-success-fg")}>{loss ? `−${formatPrice(-profitPer100)}` : formatPrice(profitPer100)}</span>
              </li>
            </ul>
          </div>
        ) : (
          <p className="text-sm text-fg-muted"><UiText>No sales delivered in this month yet. Profit appears as orders are delivered.</UiText></p>
        )}
      </div>

      {trend && <ProfitTrend trend={trend} current={current} />}

      {stockGain && (
        <Link href={stockGain.href} className="mt-6 flex items-start gap-2 rounded-2xl bg-warning-soft/90 px-4 py-3 text-sm text-warning-fg hover:bg-warning-100" data-testid="owner-month-stock-gain">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <UiText>This profit includes <span className="font-medium tabular-nums">{formatPrice(stockGain.amount ?? 0)}</span> of stock added without a purchase or a fill. The real profit is lower until that stock is counted again or its purchase is recorded.</UiText>
          </span>
        </Link>
      )}
      {loss && <p className="mt-5 text-xs text-fg-muted"><UiText>Costs were more than sales this month — usually ads or one-time setup costs. A working partner gets nothing for a loss month.</UiText></p>}
    </section>
  );
}

// ── one tap for each everyday entry ───────────────────────────────────────────────────────────────────────────────────

function ActionKeys({ onAdd }: { onAdd: (a: Adding) => void }) {
  const { can } = useCapabilities();
  // Four everyday keys (ChatGPT consultation 6); putting money in, taking it out and paying a partner are in New.
  const keys: Array<{ label: string; icon: LucideIcon; kind?: QuickAddKind; href?: string; testId: string }> = [
    { label: "Add cost", icon: Receipt, kind: "EXPENSE", testId: "key-expense" },
    { label: "Pay a bill", icon: FileText, href: "/admin/finance/bills", testId: "key-bills" },
    ...(can("finance.transact") ? [{ label: "Move money", icon: ArrowLeftRight, kind: "TRANSFER" as const, testId: "key-transfer" }] : []),
    { label: "Close month", icon: CalendarCheck, href: "/admin/finance/month-end", testId: "key-month-end" },
  ];
  return (
    <nav aria-label="Quick actions" className="-mx-1 overflow-x-auto pb-1">
      <ul className="flex min-w-max gap-2 px-1 sm:min-w-0 sm:flex-wrap sm:gap-x-6 sm:gap-y-3">
        {keys.map((k) => {
          const inner = (
            <>
              <span className="liquid-key"><k.icon className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden="true" /></span>
              <span className="mt-2 block min-w-[5.5rem] whitespace-nowrap text-center text-sm text-fg"><UiText>{k.label}</UiText></span>
            </>
          );
          return (
            <li key={k.label} className="flex justify-center">
              {k.href ? (
                <Link href={k.href} className="group flex flex-col items-center rounded-2xl p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50" data-testid={k.testId}>{inner}</Link>
              ) : (
                <button type="button" onClick={() => onAdd({ kind: k.kind })} className="group flex flex-col items-center rounded-2xl p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50" data-testid={k.testId}>{inner}</button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// ── cash position: what there is, what is coming, what is owed ─────────────────────────────────────────────────────────

function CashPosition({ money }: { money: Home["money"] }) {
  const adUnpaid = Math.max(0, -money.inBusiness.adAccounts);
  const accounts = [
    { label: "Cash", value: money.withUs.cash },
    { label: "Bank", value: money.withUs.bank },
    { label: "bKash & Nagad", value: money.withUs.wallets },
  ];
  const coming = [
    { label: "Coming from Steadfast", hint: "Collected, not paid out yet", value: money.owedToUs.courier, href: "/admin/finance/courier", always: true },
    { label: "Coming from payment gateways", value: money.owedToUs.gateways, href: "/admin/finance/settlements" },
    { label: "Customers still owe", value: money.owedToUs.customers, href: "/admin/finance/bills?view=in" },
  ].filter((r) => r.always || Math.abs(r.value) >= 1);
  const owe = [
    { label: "You owe suppliers", value: money.weOwe.suppliers, href: "/admin/finance/bills", always: true },
    { label: "You owe the owner", value: money.weOwe.owner, href: "/admin/finance/bills" },
    { label: "Loans to repay", value: money.weOwe.loans, href: "/admin/finance/bills" },
    // Ad spend booked with no payment to the ad account recorded (card charges not entered yet): money that has gone or is owed.
    { label: "Ad spend not paid yet", hint: "No card payment recorded", value: adUnpaid, href: "/admin/finance/ads" },
  ].filter((r) => r.always || Math.abs(r.value) >= 1);
  const inBusiness = [
    { label: "Goods in stock, at cost", value: money.inBusiness.stock, href: "/admin/stock" },
    { label: "Paid in advance", value: money.inBusiness.prepaid, href: "/admin/finance/prepaid" },
  ].filter((r) => Math.abs(r.value) >= 1);
  const comingTotal = money.owedToUs.courier + money.owedToUs.gateways + money.owedToUs.customers;
  const oweTotal = money.weOwe.suppliers + money.weOwe.owner + money.weOwe.loans + adUnpaid;
  const left = money.withUs.total + comingTotal - oweTotal;
  const row = (r: { label: string; hint?: string; value: number; href: string }) => (
    <li key={r.label}>
      <Link href={r.href} className="flex min-h-11 items-center gap-3 rounded-lg py-1.5 text-sm hover:text-accent">
        <span className="min-w-0 flex-1 text-fg-muted"><UiText>{r.label}</UiText>{r.hint && <span className="block text-xs text-fg-subtle"><UiText>{r.hint}</UiText></span>}</span>
        <span className="font-semibold tabular-nums text-fg">{signed(r.value)}</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
      </Link>
    </li>
  );
  return (
    <section aria-labelledby="cash-title" className="liquid p-5 sm:p-6" data-testid="owner-money">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h2 id="cash-title" className="ui-heading"><UiText>Cash position</UiText></h2>
        <p className="text-sm text-fg-muted"><UiText>What you have, what is coming and what you owe</UiText></p>
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-8">
        <Link href="/admin/finance/accounts" className="group block min-w-0 rounded-xl" data-testid="owner-cash-total">
          <span className="sr-only"><UiText>Cash, bank and bKash:</UiText> </span>
          <span className="block text-sm text-fg-muted"><UiText>Total you have</UiText></span>
          <span className="mt-1 block text-figure-md font-semibold tabular-nums text-fg group-hover:text-accent">{signed(money.withUs.total)}</span>
          <span className="mt-3 grid grid-cols-3 gap-3 border-t border-line-subtle pt-3">
            {accounts.map((a) => (
              <span key={a.label} className="min-w-0">
                <span className="block truncate text-xs text-fg-muted"><UiText>{a.label}</UiText></span>
                <span className="block font-semibold tabular-nums text-fg">{signed(a.value)}</span>
              </span>
            ))}
          </span>
        </Link>
        <div className="min-w-0 space-y-3 lg:border-l lg:border-line-subtle lg:pl-8">
          <ul>{coming.map(row)}</ul>
          <ul className="border-t border-line-subtle pt-2">{owe.map(row)}</ul>
        </div>
        <div className={cn("rounded-xl p-4", left < 0 ? "bg-danger-soft text-danger-fg" : "bg-success-soft text-success-fg")} data-testid="owner-cash-left">
          <p className="text-sm font-medium"><UiText>Left after dues</UiText></p>
          <p className={cn("mt-1 text-figure-md font-semibold tabular-nums", left < 0 && "text-danger-fg")}>{signed(left)}</p>
          <p className="mt-1 text-xs"><UiText>What you have + money coming − what you owe</UiText></p>
        </div>
      </div>
      {inBusiness.length > 0 && (
        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-subtle pt-3 text-sm text-fg-muted">
          <span><UiText>Also in the business:</UiText></span>
          {inBusiness.map((r) => (
            <Link key={r.label} href={r.href} className="hover:text-accent"><UiText>{r.label}</UiText> <span className="font-semibold tabular-nums text-fg">{signed(r.value)}</span></Link>
          ))}
        </p>
      )}
    </section>
  );
}

// ── what needs the owner ──────────────────────────────────────────────────────────────────────────────────────────────

function todoText(t: Home["todo"][number]): string {
  switch (t.kind) {
    case "BOOKS_NOT_STARTED": return "Start your books so profit can be worked out";
    case "PAYOUT_WAITING": return `${t.count} Steadfast payout${t.count === 1 ? "" : "s"} waiting for a look (${formatPrice(t.amount ?? 0)})`;
    case "PAY_PARTNER": return `Pay ${t.name} ${formatPrice(t.amount ?? 0)}`;
    case "RENEW_SOON": return `Renew ${t.name} before ${new Date(`${t.date}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
    case "EXPIRED": return `${t.name} has run out — renew it`;
    case "APPROVE_MONEY": return `${t.count} money movement${t.count === 1 ? "" : "s"} waiting for your approval`;
  }
}

function Todo({ items: all, critical, onPay }: { items: Home["todo"]; critical: FinanceAlert[]; onPay: (partnerId: string) => void }) {
  const items = critical.some((a) => a.key === "books.not_started") ? all.filter((t) => t.kind !== "BOOKS_NOT_STARTED") : all;
  if (!items.length && !critical.length) {
    return (
      <p className="liquid flex items-start gap-3 px-5 py-4 text-sm text-fg-muted" data-testid="owner-todo-empty">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-fg" aria-hidden="true" />
        <span><span className="block font-medium text-fg"><UiText>Nothing needs you right now</UiText></span><UiText>Sales, Steadfast payouts and partner shares are kept up to date automatically.</UiText></span>
      </p>
    );
  }
  return (
    <section aria-labelledby="todo-title" data-testid="owner-todo">
      <h2 id="todo-title" className="ui-heading mb-3"><UiText>Needs you</UiText></h2>
      <ul className="liquid divide-y divide-line-subtle overflow-hidden">
        {critical.map((a) => (
          <li key={a.key}>
            <Link href={a.href} className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm hover:bg-white/60" data-testid="owner-todo-critical">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-danger-solid" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-fg"><UiText>{a.title}</UiText>{a.amount ? <> · <span className="tabular-nums">{formatPrice(a.amount)}</span></> : null}</span>
                <span className="block text-xs text-fg-muted"><UiText>{a.action}</UiText></span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
            </Link>
          </li>
        ))}
        {items.map((t, i) => (
          <li key={`${t.kind}-${i}`}>
            {t.kind === "PAY_PARTNER" ? (
              <div className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-warning-solid" aria-hidden="true" />
                <span className="flex-1 text-fg"><UiText>{todoText(t)}</UiText></span>
                <Button size="sm" className="rounded-full" onClick={() => onPay(t.partnerId ?? "")}>Pay</Button>
              </div>
            ) : (
              <Link href={t.href} className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm hover:bg-white/60">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-warning-solid" aria-hidden="true" />
                <span className="flex-1 text-fg"><UiText>{todoText(t)}</UiText></span>
                <ChevronRight className="h-4 w-4 text-fg-muted" aria-hidden="true" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── owner and partners ────────────────────────────────────────────────────────────────────────────────────────────────

function People({ people, onAdd }: { people: NonNullable<Home["people"]>; onAdd: (a: Adding) => void }) {
  const o = people.owner;
  return (
    <section aria-labelledby="people-title" data-testid="owner-people">
      <h2 id="people-title" className="ui-heading mb-3"><UiText>Owner &amp; partners</UiText></h2>
      <div className="liquid overflow-hidden">
        {o && (
          <Link href="/admin/finance/equity" className="block px-5 py-4 hover:bg-white/60">
            <p className="text-base font-medium text-fg">{o.name}</p>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
              <div><dt className="text-xs text-fg-muted"><UiText>Net capital</UiText></dt><dd className="font-medium tabular-nums text-fg">{signed(o.netCapital)}</dd></div>
              <div><dt className="text-xs text-fg-muted"><UiText>Drawings</UiText></dt><dd className="font-medium tabular-nums text-fg">{signed(o.drawings)}</dd></div>
            </dl>
          </Link>
        )}
        <ul className="divide-y divide-line-subtle border-t border-line-subtle">
          {people.partners.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="text-base font-medium text-fg">
                  {p.name}{" "}
                  <span className="text-sm font-normal text-fg-muted"><UiText>{p.status === "LEFT" ? "left" : p.sharePct !== null ? `${p.sharePct}% of profit` : "no profit share now"}</UiText></span>
                </p>
                <p className="text-sm text-fg-muted">
                  {p.available > 0 ? <><UiText>Can be paid now</UiText> <span className="tabular-nums text-fg">{formatPrice(p.available)}</span></>
                    : p.paidInAdvance > 0 ? <><UiText>Paid <span className="tabular-nums text-fg">{formatPrice(p.paidInAdvance)}</span> in advance</UiText></>
                    : <UiText>Nothing to pay now</UiText>}
                  {p.pending > 0 && <><UiText>. <span className="tabular-nums text-fg">{formatPrice(p.pending)}</span> waiting for approval</UiText></>}
                  {p.runningMonth && <><UiText>. This month so far <span className="tabular-nums text-fg">{formatPrice(p.runningMonth.shareSoFar)}</span> (estimate)</UiText></>}
                </p>
              </div>
              {p.available > 0 && <Button size="sm" className="rounded-full" onClick={() => onAdd({ kind: "PAY_PARTNER", partnerId: p.id })}>Pay</Button>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
