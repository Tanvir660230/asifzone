"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, Phone } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CallLink } from "@/components/admin/softphone/call-link";
import { getErrorMessage } from "@/lib/api-client";
import { getOwedToYou, owedToYouKey, type OwedOrder } from "@/lib/api/finance-books";
import { owedFor, summariseOwed } from "@/lib/finance/owed-summary";
import { formatPrice as formatExact } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const formatPrice = (v: number) => formatExact(Math.round(v));
const FIRST = 50;

/**
 * Money › Bills to pay › Owed to you (docs/FINANCE_SIMPLE.md): what the courier and the gateways still have to pay out,
 * then each customer who owes, longest waiting first, with a way to call them and to open the order.
 */
export function OwedToYouView({ enabled }: { enabled: boolean }) {
  const say = useUiWords();
  const q = useQuery({ queryKey: owedToYouKey(), queryFn: getOwedToYou, enabled });
  const [all, setAll] = useState(false);

  if (q.isError) {
    return (
      <Alert variant="danger" loadFailed title="Couldn't load who owes you" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>
        {getErrorMessage(q.error, "Try again in a moment.")}
      </Alert>
    );
  }
  if (!q.data) {
    return (
      <div className="space-y-7" aria-busy="true" aria-label={say("Loading who owes you")}>
        <Skeleton className="h-36 w-full rounded-3xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }

  const d = q.data;
  const { total, customers, ahead, back } = summariseOwed(d);
  const coming = [
    { label: "Steadfast", hint: "Collected from customers, not paid out to you yet", value: d.courier, href: "/admin/finance/courier" },
    { label: "Payment gateways", hint: "Paid online, not in your bank yet", value: d.gateways, href: "/admin/finance/settlements" },
    { label: "Payments received by hand", hint: "Not put in a cash, bank or wallet account yet", value: d.notBanked, href: "/admin/finance/accounts" },
  ].filter((r) => r.value >= 1);
  const shown = all ? d.customers : d.customers.slice(0, FIRST);

  return (
    <>
      {total >= 1 ? (
        <section className="liquid-pass p-5 sm:p-6" aria-label={say("What is owed to you")} data-testid="owed-total">
          <p className="text-base font-medium text-fg-muted"><UiText>Owed to you</UiText></p>
          <p className="mt-1 text-figure-md font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg">{formatPrice(total)}</p>
          <p className="mt-2 text-base text-fg-muted">
            {customers >= 1 && total - customers < 1 ? "All of it from customers" : customers >= 1 ? <><span className="font-medium tabular-nums">{formatPrice(customers)}</span> <UiText>of it from customers</UiText></> : "Nothing from customers"}
          </p>
          {ahead + back >= 1 && <p className="mt-1 text-sm text-fg-muted"><UiText>The Overview shows less: it takes off the {formatPrice(ahead + back)} customers paid ahead or paid too much.</UiText></p>}
        </section>
      ) : (
        <p className="liquid flex items-start gap-3 px-5 py-4 text-sm text-fg-muted" data-testid="owed-empty">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-fg" aria-hidden="true" />
          <span><span className="block font-medium text-fg"><UiText>Nobody owes you anything right now</UiText></span><UiText>Money the courier or a gateway still has to pay out, and customers who haven&apos;t paid in full, appear here.</UiText></span>
        </p>
      )}

      {coming.length > 0 && (
        <Group id="coming" title="On its way" hint="Already paid by customers" total={coming.reduce((t, r) => t + r.value, 0)}>
          {coming.map((r) => (
            <li key={r.label}>
              <Link href={r.href} className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm hover:bg-white/60">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-fg"><UiText>{r.label}</UiText></span>
                  <span className="block text-xs text-fg-muted"><UiText>{r.hint}</UiText></span>
                </span>
                <span className="shrink-0 tabular-nums text-fg">{formatPrice(r.value)}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </Group>
      )}

      {customers >= 1 && (
        <Group id="customers" title="Customers" hint="Not paid in full, longest waiting first" total={customers}>
          {shown.map((o) => <OrderRow key={o.orderId} order={o} />)}
          {d.customers.length > shown.length && (
            <li className="px-5 py-3">
              <Button variant="outline" size="sm" onClick={() => setAll(true)}>Show all {d.customers.length}</Button>
            </li>
          )}
          {d.withoutOrder >= 1 && <PlainRow title="Not linked to an order" hint="Opening balance or an entry made by hand" amount={d.withoutOrder} />}
        </Group>
      )}

      {ahead >= 1 && (
        <Group id="ahead" title="Paid ahead" hint="Paid you already, goods not delivered yet. Not counted above" total={ahead}>
          {d.paidAhead.map((o) => <OrderRow key={o.orderId} order={o} when="Paid" />)}
        </Group>
      )}

      {back >= 1 && (
        <Group id="back" title="You owe customers" hint="They paid more than their order came to. Not counted above" total={back}>
          {d.toCustomers.map((o) => <OrderRow key={o.orderId} order={o} />)}
          {d.withoutOrder <= -1 && <PlainRow title="Not linked to an order" hint="Opening balance or an entry made by hand" amount={-d.withoutOrder} />}
        </Group>
      )}
    </>
  );
}

function Group({ id, title, hint, total, children }: { id: string; title: string; hint: string; total: number; children: ReactNode }) {
  return (
    <section aria-labelledby={`owed-${id}`} data-testid={`owed-${id}`}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`owed-${id}`} className="text-lg font-semibold tracking-tight text-fg"><UiText>{title}</UiText></h2>
          <p className="text-sm text-fg-muted"><UiText>{hint}</UiText></p>
        </div>
        <p className="shrink-0 text-lg font-semibold tabular-nums text-fg">{formatPrice(total)}</p>
      </div>
      <ul className="liquid divide-y divide-line-subtle overflow-hidden">{children}</ul>
    </section>
  );
}

function PlainRow({ title, hint, amount }: { title: string; hint: string; amount: number }) {
  return (
    <li className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-fg"><UiText>{title}</UiText></span>
        <span className="block text-xs text-fg-muted"><UiText>{hint}</UiText></span>
      </span>
      <span className="shrink-0 tabular-nums text-fg">{formatPrice(amount)}</span>
    </li>
  );
}

function OrderRow({ order: o, when }: { order: OwedOrder; when?: "Paid" }) {
  const say = useUiWords();
  const waiting = when ? (o.days <= 0 ? "paid today" : `paid ${o.days} day${o.days === 1 ? "" : "s"} ago`) : owedFor(o.days);
  if (!o.orderNumber) return <PlainRow title="An order that was deleted" hint={`Owed ${owedFor(o.days)}`} amount={o.amount} />;
  const who = o.customerName ?? fill(say("Order {number}"), { number: o.orderNumber });
  return (
    <li className="flex items-center text-sm" data-testid="owed-order">
      <Link href={`/admin/orders/${o.orderId}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-3 pl-5 pr-3 hover:bg-white/60">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-fg">{who}</span>
          <span className="block text-xs text-fg-muted">{o.customerName ? `${o.orderNumber} · ` : ""}<span className="whitespace-nowrap">{waiting}</span></span>
          {o.needsDecision && <Badge variant="warning" className="mt-1"><UiText>Courier brought less: say why</UiText></Badge>}
        </span>
        <span className="shrink-0 tabular-nums text-fg">{formatPrice(o.amount)}</span>
      </Link>
      {o.customerPhone && (
        <CallLink phone={o.customerPhone} name={o.customerName ?? undefined} orderId={o.orderId} aria-label={fill(say("Call {name}"), { name: who })} className="mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-white/60 hover:text-accent">
          <Phone className="h-4 w-4" aria-hidden="true" />
        </CallLink>
      )}
    </li>
  );
}
