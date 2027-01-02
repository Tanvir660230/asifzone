"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Receipt } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/admin/empty-state";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useCapabilities } from "@/hooks/use-capability";
import { useCreateParam } from "@/hooks/use-create-param";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import * as booksApi from "@/lib/api/finance-books";
import type { Commitment, CommitmentFrequency, CommitmentPeriod, CostBehaviour } from "@/lib/api/finance";
import { formatBookDate, formatPrice } from "@/lib/format";
import { ExpenseImportModal, NewCategoryModal } from "@/components/admin/finance/expense-import";
import { AddCostSheet } from "@/components/admin/finance/add-cost-sheet";
import { PermissionState } from "@/components/admin/permission-state";
import { todayLocal } from "@/lib/datetime-local";
import { AccountChips, AmountInput, ChoiceChips, EVERYDAY_COSTS } from "@/components/admin/finance/glass";
import { UiText } from "@/components/ui/ui-text";

const PERIOD_BADGE: Record<CommitmentPeriod["status"], { variant: "success" | "warning" | "danger" | "neutral"; label: string }> = {
  PAID: { variant: "success", label: "paid" }, AWAITING_APPROVAL: { variant: "warning", label: "awaiting approval" }, OVERDUE: { variant: "danger", label: "overdue" }, DUE: { variant: "neutral", label: "due" },
};
const STATUS_LABEL: Record<string, string> = { POSTED: "paid", PENDING_APPROVAL: "awaiting approval", REJECTED: "rejected", REVERSED: "reversed" };
const FREQ_LABEL: Record<CommitmentFrequency, string> = { MONTHLY: "monthly", QUARTERLY: "quarterly", YEARLY: "yearly" };
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random()}`);

/** Expenses and recurring commitments (docs/FINANCE_EXPENSES.md): operating costs paid from cash, a bank or a wallet,
 * and the costs owed every period — what is due, overdue and paid, the fixed monthly base and the break-even revenue. */
export default function ExpensesPage() {
  const { can, ready } = useCapabilities();
  const queryClient = useQueryClient();
  const allowed = can("finance.view");
  const today = todayLocal();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [recording, setRecording] = useState<{ commitment?: Commitment; period?: CommitmentPeriod } | null>(null);
  const [newCommitment, setNewCommitment] = useState(false);
  const [importing, setImporting] = useState(false);
  const [addingCost, setAddingCost] = useState(false);
  const [newCategory, setNewCategory] = useState(false);
  useCreateParam("expense", () => setRecording({}));
  const period = { from: from || undefined, to: to || undefined };
  const summary = useQuery({ queryKey: financeApi.expenseKeys.summary(period), queryFn: () => financeApi.getExpenseSummary(period), enabled: allowed && !(from && to && from > to) });
  const list = useQuery({ queryKey: financeApi.expenseKeys.list({ ...period, pageSize: 100 }), queryFn: () => financeApi.listExpenses({ ...period, pageSize: 100 }), enabled: allowed && !(from && to && from > to) });
  const commitments = useQuery({ queryKey: financeApi.expenseKeys.commitments(), queryFn: financeApi.listCommitments, enabled: allowed });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["finance"] });

  if (ready && !allowed) {
    return (
      <div>
        <ModuleTabs />
        <PermissionState icon={Receipt} page="Expenses" />
      </div>
    );
  }
  const s = summary.data;
  return (
    <ListPage
      title="Expenses"
      description="Operating costs paid from cash, a bank or a wallet, and what you owe every month. Costs bought on credit are supplier bills."
      action={can("finance.transact") && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setImporting(true)} data-testid="import-expenses">From a file</Button>
          {can("finance.configure") && <Button size="sm" variant="outline" onClick={() => setNewCategory(true)} data-testid="new-category">New category</Button>}
          <Button size="sm" variant="outline" onClick={() => setNewCommitment(true)} data-testid="new-commitment">Recurring cost</Button>
          <Button size="sm" className="order-first sm:order-last" onClick={() => setAddingCost(true)} data-testid="record-expense"><Plus className="h-4 w-4" /> Add cost</Button>
        </div>
      )}
      className="space-y-6 max-sm:space-y-4"
    >
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Spent this period" value={s ? formatPrice(s.totals.total) : "…"} hint={s ? `${formatPrice(s.totals.fixed)} fixed · ${formatPrice(s.totals.variable)} variable` : undefined} />
        <Stat label="Fixed costs a month" value={s ? formatPrice(s.fixedMonthlyCommitments) : "…"} hint="From recurring costs" />
        <Stat label="Gross margin" value={s ? (s.grossMarginPct === null ? "—" : `${s.grossMarginPct}%`) : "…"} hint="Same period, from the books" />
        <Stat label="Break-even sales a month" value={s ? (s.breakEvenMonthlyRevenue === null ? "—" : formatPrice(s.breakEvenMonthlyRevenue)) : "…"} hint={s && s.breakEvenMonthlyRevenue === null ? "Needs sales with a margin in the period" : "Fixed costs ÷ gross margin"} />
      </dl>

      <section className="space-y-2">
        <h2 className="ui-heading"><UiText>Recurring costs</UiText></h2>
        {commitments.isLoading && <Skeleton className="h-24 w-full" />}
        {commitments.isError && <Alert variant="danger" loadFailed title="Recurring costs couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => commitments.refetch()}>Retry</Button>}>{getErrorMessage(commitments.error, "")}</Alert>}
        {commitments.data && (commitments.data.commitments.length ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {commitments.data.commitments.map((c) => (
              <Card key={c.id} className="space-y-3 p-4" data-testid="commitment-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-fg">{c.name}</p>
                    <p className="text-xs text-fg-muted"><UiText>{formatPrice(c.amount)} {FREQ_LABEL[c.frequency]} on day {c.dayOfMonth} · {c.expenseAccount.code} {c.expenseAccount.name} · {c.costBehaviour === "FIXED" ? "fixed" : "variable"}{c.payee ? ` · ${c.payee}` : ""}</UiText></p>
                  </div>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {c.schedule.map((p) => (
                    <li key={p.periodKey} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="tabular-nums text-fg">{formatBookDate(p.dueDate)}</span>
                      <span className="flex items-center gap-2">
                        <Badge variant={PERIOD_BADGE[p.status].variant}>{PERIOD_BADGE[p.status].label}</Badge>
                        {(p.status === "DUE" || p.status === "OVERDUE") && can("finance.transact") && <Button size="sm" variant="outline" onClick={() => setRecording({ commitment: c, period: p })}>Pay</Button>}
                        {p.expense && <span className="text-xs text-fg-muted">{p.expense.number}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        ) : (
          <p className="text-sm text-fg-muted"><UiText>No recurring costs yet — add rent, salaries or subscriptions to see what is due each month.</UiText></p>
        ))}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="ui-heading"><UiText>Expenses</UiText></h2>
          <div className="flex gap-3">
            <Field htmlFor="ex-from" label="From" className="w-40"><Input id="ex-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field htmlFor="ex-to" label="To" className="w-40" error={from && to && from > to ? "Before From" : undefined}><Input id="ex-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
        </div>
        {list.isLoading && <Skeleton className="h-32 w-full" />}
        {list.isError && <Alert variant="danger" loadFailed title="Expenses couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => list.refetch()}>Retry</Button>}>{getErrorMessage(list.error, "")}</Alert>}
        {list.data && (list.data.expenses.length ? (
          <div className="liquid divide-y divide-line overflow-hidden text-sm">
            {list.data.expenses.map((e) => (
              <div key={e.id} className="flex items-start justify-between gap-3 px-4 py-3" data-testid="expense-row">
                <span className="min-w-0 flex-1">
                  <span className="text-fg">{e.description}</span>
                  <span className="block text-xs text-fg-muted"><UiText>{e.number} · {formatBookDate(e.expenseDate)} · {e.expenseAccount.code} {e.expenseAccount.name}{e.paidFrom ? ` · from ${e.paidFrom.name}` : ""}{e.payee ? ` · ${e.payee}` : ""}</UiText></span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={e.status === "POSTED" ? "font-medium tabular-nums text-fg" : "tabular-nums text-fg-muted line-through"}>{formatPrice(e.amount)}</span>
                  <span className="block text-xs text-fg-muted"><UiText>{e.costBehaviour === "FIXED" ? "fixed" : "variable"} · {STATUS_LABEL[e.status] ?? e.status}</UiText></span>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Receipt} title="No expenses in this period" description="Record what the business pays for — rent, packaging, ads." />
        ))}
      </section>

      {recording && <ExpenseModal preset={recording} onClose={() => setRecording(null)} onDone={() => { setRecording(null); refresh(); }} />}
      {addingCost && <AddCostSheet onClose={() => setAddingCost(false)} onDone={refresh} />}
      {importing && <ExpenseImportModal onClose={() => setImporting(false)} onDone={() => { setImporting(false); refresh(); }} />}
      {newCategory && <NewCategoryModal onClose={() => setNewCategory(false)} onDone={() => setNewCategory(false)} />}
      {newCommitment && <CommitmentModal onClose={() => setNewCommitment(false)} onDone={() => { setNewCommitment(false); refresh(); }} />}
    </ListPage>
  );
}

function useAccounts() {
  const chart = useQuery({ queryKey: financeApi.ledgerKeys.chart(), queryFn: financeApi.listChart });
  const money = useQuery({ queryKey: ["finance", "financial-accounts"], queryFn: financeApi.listFinancialAccounts });
  const expense = useMemo(() => (chart.data?.accounts ?? []).filter((a) => a.isPostable && a.isActive && !a.restricted && (a.type === "EXPENSE" || a.type === "OTHER_EXPENSE")), [chart.data]);
  const paying = useMemo(() => (money.data?.financialAccounts ?? []).filter((a) => a.isActive && ["CASH", "BANK", "MOBILE_WALLET"].includes(a.kind)), [money.data]);
  return { expense, paying, loading: chart.isLoading || money.isLoading };
}

function ExpenseModal({ preset, onClose, onDone }: { preset: { commitment?: Commitment; period?: CommitmentPeriod }; onClose: () => void; onDone: () => void }) {
  const { expense, paying } = useAccounts();
  const c = preset.commitment;
  const [accountId, setAccountId] = useState(c?.expenseAccount.id ?? "");
  const [amount, setAmount] = useState(c ? String(c.amount) : "");
  const [fromId, setFromId] = useState(c?.financialAccount?.id ?? "");
  const [date, setDate] = useState(() => todayLocal());
  const [behaviour, setBehaviour] = useState<CostBehaviour>(c?.costBehaviour ?? "VARIABLE");
  const [description, setDescription] = useState(c && preset.period ? `${c.name} — ${preset.period.periodKey}` : "");
  const [payee, setPayee] = useState(c?.payee ?? "");
  const [reference, setReference] = useState("");
  // Owner's books §2: paid from the owner's own pocket — owed back to them, or added as their capital.
  const [pocket, setPocket] = useState<"" | "REIMBURSE" | "CAPITAL">("");
  const [key] = useState(newKey);
  // the everyday kinds first; the rest (and whichever is picked) one tap away
  const [allKinds, setAllKinds] = useState(false);
  const everyday = expense.filter((a) => EVERYDAY_COSTS.includes(a.code)).sort((a, b) => EVERYDAY_COSTS.indexOf(a.code) - EVERYDAY_COSTS.indexOf(b.code));
  const kinds = allKinds || !everyday.length ? expense : [...everyday, ...expense.filter((a) => a.id === accountId && !EVERYDAY_COSTS.includes(a.code))];
  const moreKinds = expense.length - kinds.length;
  const value = Number(amount);
  const cashAccounts = paying.filter((a) => a.kind === "CASH");
  const valid = Boolean(accountId) && Boolean(fromId) && value > 0 && (Boolean(c) || description.trim().length > 0) && (!pocket || cashAccounts.some((a) => a.id === fromId));
  const save = useMutation({
    mutationFn: () => pocket
      ? booksApi.ownerPaidExpense({ cashFinancialAccountId: fromId, expenseAccountId: accountId, amount: value, expenseDate: date, description: description.trim() || (c ? c.name : "Expense"), payee: payee.trim() || null, reference: reference.trim() || null, funding: pocket }, key)
      : financeApi.recordExpense({
      expenseDate: date, expenseAccountId: accountId, amount: value, fromFinancialAccountId: fromId, costBehaviour: behaviour, description: description.trim() || null, payee: payee.trim() || null, reference: reference.trim() || null,
      ...(c && preset.period ? { commitmentId: c.id, periodKey: preset.period.periodKey } : {}),
    }, key),
    onSuccess: (r) => { toast.success(r.expense.status === "POSTED" ? `${r.expense.number} paid` : `${r.expense.number} waits for approval in Money accounts`); onDone(); },
    onError: (err) => toast.error(getErrorMessage(err, "The expense couldn't be recorded")),
  });
  return (
    <Modal open onClose={onClose} title={c ? `Pay ${c.name}${preset.period ? ` — ${preset.period.periodKey}` : ""}` : "Record an expense"} description="The money leaves the account you choose now. Large payments wait for approval." widthClassName="max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate()} data-testid="confirm-expense">Pay {value > 0 ? formatPrice(value) : ""}</Button></>}>
      <div data-area="finance" className="space-y-5">
        <AmountInput id="ex-amount" value={amount} onChange={setAmount} autoFocus={!c} />
        <div>
          <ChoiceChips label="What kind of expense?" hint="It decides where it shows in profit." value={accountId} onChange={setAccountId} options={kinds.map((a) => ({ value: a.id, label: a.name }))} testId="ex-acc" />
          {moreKinds > 0 && <Button type="button" size="sm" variant="ghost" className="mt-1 -ml-2" onClick={() => setAllKinds(true)} data-testid="ex-more-kinds">Show {moreKinds} more kinds</Button>}
        </div>
        {!c && (
          <ChoiceChips
            label="Whose money?"
            hint={pocket ? "It passes through the cash account you choose — the owner's money in, the expense out" : undefined}
            value={pocket || "BUSINESS"}
            onChange={(v) => { setPocket(v === "BUSINESS" ? "" : v); setFromId(""); }}
            options={[
              { value: "BUSINESS", label: "The business’s" },
              { value: "REIMBURSE", label: "The owner’s — repay later" },
              { value: "CAPITAL", label: "The owner’s — keep it in" },
            ]}
            testId="expense-pocket"
          />
        )}
        <AccountChips label={pocket ? "Through cash account" : "Paid from"} accounts={pocket ? cashAccounts : paying} value={fromId} onChange={setFromId} empty="No cash, bank or wallet account yet — add one in Money › Accounts & cash." testId="ex-from-acc" />
        <ChoiceChips label="Does it change with sales?" value={behaviour} onChange={setBehaviour} options={[{ value: "VARIABLE", label: "Yes — variable" }, { value: "FIXED", label: "No — fixed" }]} testId="ex-beh" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field htmlFor="ex-desc" label="What was it?" required={!c} className="sm:col-span-2"><Input id="ex-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="e.g. 200 bubble poly bags" /></Field>
          <Field htmlFor="ex-date" label="Date"><Input id="ex-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field htmlFor="ex-payee" label="Paid to"><Input id="ex-payee" value={payee} onChange={(e) => setPayee(e.target.value)} maxLength={200} /></Field>
          <Field htmlFor="ex-ref" label="Receipt or cheque number" className="sm:col-span-2"><Input id="ex-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function CommitmentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { expense, paying } = useAccounts();
  const [name, setName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState<CommitmentFrequency>("MONTHLY");
  const [day, setDay] = useState("1");
  const [start, setStart] = useState(() => todayLocal());
  const [behaviour, setBehaviour] = useState<CostBehaviour>("FIXED");
  const [fromId, setFromId] = useState("");
  const [payee, setPayee] = useState("");
  const d = Number(day);
  const valid = name.trim().length >= 2 && Boolean(accountId) && Number(amount) > 0 && Number.isInteger(d) && d >= 1 && d <= 28 && Boolean(start);
  const save = useMutation({
    mutationFn: () => financeApi.createCommitment({ name: name.trim(), expenseAccountId: accountId, amount: Number(amount), frequency, dayOfMonth: d, startDate: start, costBehaviour: behaviour, financialAccountId: fromId || null, payee: payee.trim() || null }),
    onSuccess: (c) => { toast.success(`${c.name} added`); onDone(); },
    onError: (err) => toast.error(getErrorMessage(err, "The recurring cost couldn't be saved")),
  });
  return (
    <Modal open onClose={onClose} title="Recurring cost" description="Rent, salaries, subscriptions — anything owed every period. Nothing is paid until you pay a period." widthClassName="max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate()} data-testid="confirm-commitment">Add</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field htmlFor="cm-name" label="Name" required className="sm:col-span-2"><Input id="cm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Shop rent" maxLength={120} /></Field>
        <Field htmlFor="cm-acc" label="Expense" required className="sm:col-span-2">
          <Select id="cm-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value=""><UiText>Choose…</UiText></option>
            {expense.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
          </Select>
        </Field>
        <Field htmlFor="cm-amount" label="Amount" required><Input id="cm-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field htmlFor="cm-freq" label="Every">
          <Select id="cm-freq" value={frequency} onChange={(e) => setFrequency(e.target.value as CommitmentFrequency)}>
            <option value="MONTHLY"><UiText>Month</UiText></option>
            <option value="QUARTERLY"><UiText>Quarter</UiText></option>
            <option value="YEARLY"><UiText>Year</UiText></option>
          </Select>
        </Field>
        <Field htmlFor="cm-day" label="Due on day" hint="1–28" error={day && !(d >= 1 && d <= 28) ? "1–28" : undefined}><Input id="cm-day" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field htmlFor="cm-start" label="From"><Input id="cm-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field htmlFor="cm-beh" label="Cost behaviour">
          <Select id="cm-beh" value={behaviour} onChange={(e) => setBehaviour(e.target.value as CostBehaviour)}>
            <option value="FIXED"><UiText>Fixed</UiText></option>
            <option value="VARIABLE"><UiText>Variable</UiText></option>
          </Select>
        </Field>
        <Field htmlFor="cm-from" label="Usually paid from">
          <Select id="cm-from" value={fromId} onChange={(e) => setFromId(e.target.value)}>
            <option value="">—</option>
            {paying.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
        <Field htmlFor="cm-payee" label="Paid to" className="sm:col-span-2"><Input id="cm-payee" value={payee} onChange={(e) => setPayee(e.target.value)} maxLength={200} /></Field>
      </div>
    </Modal>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="liquid p-4">
      <dt className="text-sm text-fg-muted"><UiText>{label}</UiText></dt>
      <dd className="text-xl font-semibold tabular-nums tracking-tight text-fg">{value}</dd>
      {hint && <dd className="text-xs text-fg-muted"><UiText>{hint}</UiText></dd>}
    </div>
  );
}
