"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, CircleAlert, Truck } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import type { MoneyMatch } from "@/lib/api/finance";
import { formatBookDate, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Match the money (docs/FINANCE_ALERTS.md §2): type what the bank or bKash shows; the books say if they agree. */
export function MoneyMatchCard({ rows, courierHolds, monthEnd, today, canRecord }: { rows: MoneyMatch[]; courierHolds: number | null; monthEnd: string; today: string; canRecord: boolean }) {
  if (!rows.length && courierHolds === null) return null;
  return (
    <section aria-labelledby="money-match" className="space-y-2" data-testid="money-match">
      <h3 id="money-match" className="ui-heading">Match the money</h3>
      <p className="text-sm text-fg-muted">Open each app or statement and type the balance it shows. Nothing is changed in the books.</p>
      <Card className="divide-y divide-line p-0">
        {rows.map((m) => <MatchRow key={m.account.id} match={m} monthEnd={monthEnd} today={today} canRecord={canRecord} />)}
        {courierHolds !== null && (
          <div className="flex items-start gap-3 p-4" data-testid="money-match-courier">
            <Truck className="mt-0.5 h-5 w-5 shrink-0 text-fg-muted" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-fg">Steadfast</p>
              <p className="text-sm text-fg-muted">By the books it held <span className="tabular-nums text-fg">{formatPrice(courierHolds)}</span> on {formatBookDate(monthEnd)}, before its charges. Its parcels are checked one by one.</p>
            </div>
            <Link href="/admin/finance/courier" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "shrink-0")}>Open</Link>
          </div>
        )}
      </Card>
    </section>
  );
}

function MatchRow({ match, monthEnd, today, canRecord }: { match: MoneyMatch; monthEnd: string; today: string; canRecord: boolean }) {
  const qc = useQueryClient();
  const { account, status, check } = match;
  const done = status === "MATCHED" || (match.reconciled && status === "TODO");
  const [open, setOpen] = useState(false);
  const [asOf, setAsOf] = useState(monthEnd);
  const [amount, setAmount] = useState("");
  const valid = /^-?\d+(\.\d{1,2})?$/.test(amount.trim());
  const save = useMutation({
    mutationFn: () => financeApi.recordBalanceCheck({ financialAccountId: account.id, asOf, stated: Number(amount) }),
    onSuccess: (r) => {
      if (r.matched) toast.success(`${account.name} matches the books`);
      setOpen(false);
      setAmount("");
      void qc.invalidateQueries({ queryKey: ["finance", "month-end"] });
    },
    onError: (err) => toast.error(getErrorMessage(err, "The balance couldn't be saved")),
  });
  const editing = canRecord && (open || (status === "TODO" && !match.reconciled));
  const Icon = done ? CheckCircle2 : status === "DIFFERS" ? CircleAlert : Circle;
  const id = `mm-${account.id}`;
  return (
    <div className="p-4" data-testid="money-match-row" data-status={done ? "MATCHED" : status}>
      <div className={cn("flex items-start gap-3", status === "DIFFERS" && "max-sm:flex-wrap")}>
        <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", done ? "text-success-fg" : status === "DIFFERS" ? "text-danger-fg" : "text-warning-fg")} aria-label={done ? "Matches" : status === "DIFFERS" ? "Differs" : "To do"} />
        <div className={cn("min-w-0 flex-1", status === "DIFFERS" && "max-sm:basis-[calc(100%-2rem)]")}>
          <p className="font-medium text-fg">{account.name}</p>
          {check && status === "MATCHED" && <p className="text-sm text-fg-muted">Matches: <span className="tabular-nums">{formatPrice(check.stated)}</span> on {formatBookDate(check.asOf)}.</p>}
          {!check && match.reconciled && <p className="text-sm text-fg-muted">Its statement is reconciled.</p>}
          {!check && !match.reconciled && !canRecord && <p className="text-sm text-fg-muted">Not matched yet.</p>}
          {check && status === "DIFFERS" && (
            <div className="text-sm text-fg-muted">
              <p>It showed <span className="tabular-nums text-fg">{formatPrice(check.stated)}</span> on {formatBookDate(check.asOf)}; the books say <span className="tabular-nums text-fg">{formatPrice(check.books)}</span>.</p>
              <p className="mt-0.5 font-medium text-danger-fg">{formatPrice(Math.abs(check.difference))} {check.difference < 0 ? "less than the books. Look for a payment or fee that was not entered." : "more than the books. Look for money received that was not entered."}</p>
            </div>
          )}
        </div>
        {!editing && (
          <div className={cn("flex shrink-0 flex-wrap justify-end gap-1", status === "DIFFERS" && "max-sm:ml-8 max-sm:w-full max-sm:justify-start")}>
            {status === "DIFFERS" && <Link href={`/admin/finance/accounts/${account.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>See entries</Link>}
            {canRecord && <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Type the balance of ${account.name} again`}>Type again</Button>}
          </div>
        )}
      </div>
      {editing && (
        <form className="mt-3 grid grid-cols-2 items-end gap-3 sm:ml-8 sm:grid-cols-[11rem_12rem_auto] sm:justify-start" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
          <Field htmlFor={`${id}-amount`} label="Balance it shows"><Input id={`${id}-amount`} inputMode="decimal" autoComplete="off" className="tabular-nums" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="money-match-amount" /></Field>
          <Field htmlFor={`${id}-date`} label="On">
            <Select id={`${id}-date`} value={asOf} onChange={(e) => setAsOf(e.target.value)}>
              <option value={monthEnd}>{formatBookDate(monthEnd)}</option>
              {today !== monthEnd && <option value={today}>Today</option>}
            </Select>
          </Field>
          <div className="col-span-2 flex gap-2 sm:col-span-1">
            <Button type="submit" size="sm" className="max-sm:flex-1" loading={save.isPending} disabled={!valid} data-testid="money-match-save">Check</Button>
            {open && <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>}
          </div>
        </form>
      )}
    </div>
  );
}
