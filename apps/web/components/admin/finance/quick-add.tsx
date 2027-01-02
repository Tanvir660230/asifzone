"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronLeft, HandCoins, Receipt, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { AddCostSheet } from "./add-cost-sheet";
import { MoneyMovementDialog } from "./money-movement-dialog";
import { SupplierPaymentModal } from "@/components/admin/payables/payment-modal";
import { Skeleton } from "@/components/ui/skeleton";
import { useCapabilities } from "@/hooks/use-capability";
import * as purchasingApi from "@/lib/api/purchasing";
import type { SupplierAccount } from "@/lib/api/purchasing";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import type { PaymentMethod } from "@/lib/api/finance";
import type { OwnerHome } from "@/lib/api/finance-books";
import { formatPrice } from "@/lib/format";
import { idempotencyKeyFor, partnerPaymentScope, settleIdempotencyKey } from "@/lib/idempotency";
import { AccountChips, AmountInput, ChoiceChips } from "./glass";
import { todayLocal } from "@/lib/datetime-local";
import { UiText } from "@/components/ui/ui-text";

export type QuickAddKind = "EXPENSE" | "PAY_SUPPLIER" | "TRANSFER" | "OWNER_OUT" | "OWNER_IN" | "PAY_PARTNER";

const today = todayLocal;
const PAYING = ["CASH", "BANK", "MOBILE_WALLET"];
const METHOD: Array<{ value: PaymentMethod; label: string }> = [
  { value: "BKASH", label: "bKash" }, { value: "CASH", label: "Cash" }, { value: "NAGAD", label: "Nagad" }, { value: "BANK", label: "Bank" }, { value: "OTHER", label: "Other" },
];

/**
 * One place for everyday money entries (docs/FINANCE_OWNER_HOME.md, docs/FINANCE_SIMPLE.md): a cost paid, a supplier
 * paid, money moved between your own accounts, the owner taking money out or putting it in, paying a partner. Each is the same entry its own page makes — this is just the short way there, in the
 * Money "Liquid Glass" look: the amount first and large, then every choice a tap (no drop-downs), date and note last.
 */
export function QuickAdd({ home, initial, partnerId, onClose }: { home: OwnerHome; initial?: QuickAddKind; partnerId?: string; onClose: () => void }) {
  const [kind, setKind] = useState<QuickAddKind | undefined>(initial);
  const { can } = useCapabilities();
  const owner = home.people?.owner?.name ?? "The owner";
  const partners = home.people?.partners ?? [];
  const choices: Array<{ kind: QuickAddKind; title: string; detail: string; icon: typeof Receipt }> = [
    { kind: "EXPENSE", title: "A cost", detail: "Packaging, bills, ads, equipment — anything you paid for", icon: Receipt },
    ...(can("ap.manage") ? [{ kind: "PAY_SUPPLIER" as const, title: "Pay a supplier", detail: "Money paid against what you owe for goods", icon: Truck }] : []),
    ...(can("finance.transact") ? [{ kind: "TRANSFER" as const, title: "Move money", detail: "Between your own cash, bank and bKash — not a cost", icon: ArrowLeftRight }] : []),
    { kind: "OWNER_IN", title: `${owner} put money in`, detail: "Their own money added to the business", icon: ArrowDownLeft },
    { kind: "OWNER_OUT", title: `${owner} took money out`, detail: "Money taken out of the business for personal use", icon: ArrowUpRight },
    ...(partners.length ? [{ kind: "PAY_PARTNER" as const, title: "Pay a partner", detail: partners.map((p) => p.name).join(", "), icon: HandCoins }] : []),
  ];
  const title = (kind && choices.find((c) => c.kind === kind)?.title) || "New";
  // A cost is Add cost (docs/FINANCE_ADD_COST.md): one form for every kind of cost.
  if (kind === "EXPENSE") return <AddCostSheet onClose={onClose} />;
  // Moving money is the Transfer every money account page records — the same form, one tap from Money.
  if (kind === "TRANSFER") return <TransferSheet onClose={onClose} />;

  return (
    <Modal open onClose={onClose} title={title} description={kind ? undefined : "What would you like to record?"} widthClassName="max-w-lg">
      <div data-area="finance">
        {!kind ? (
          <ul className="grid gap-2 sm:grid-cols-2 sm:gap-3" data-testid="quick-add-choices">
            {choices.map((c) => (
              <li key={c.kind}>
                <button type="button" onClick={() => setKind(c.kind)} className="liquid group flex h-full w-full items-center gap-3 px-4 py-3 text-left sm:flex-col sm:items-start sm:p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50" data-testid={`quick-add-${c.kind.toLowerCase()}`}>
                  <span className="liquid-key h-11 w-11 shrink-0"><c.icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" /></span>
                  <span className="min-w-0"><span className="block text-base font-semibold text-fg"><UiText>{c.title}</UiText></span><span className="mt-0.5 block text-sm text-fg-muted"><UiText>{c.detail}</UiText></span></span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-5">
            {!initial && <button type="button" onClick={() => setKind(undefined)} className="-mt-1 inline-flex min-h-11 items-center gap-1 text-sm text-fg-muted hover:text-fg"><ChevronLeft className="h-4 w-4" aria-hidden="true" /> <UiText>Back</UiText></button>}
            {(kind === "OWNER_OUT" || kind === "OWNER_IN") && <OwnerMoneyForm into={kind === "OWNER_IN"} onDone={onClose} />}
            {kind === "PAY_SUPPLIER" && <PickSupplier onClose={onClose} />}
            {kind === "PAY_PARTNER" && <PayPartnerForm partners={partners} initialId={partnerId} onDone={onClose} />}
          </div>
        )}
      </div>
    </Modal>
  );
}

function useMoneyAccounts(kinds: string[]) {
  const q = useQuery({ queryKey: financeApi.financeKeys.accounts(), queryFn: financeApi.listFinancialAccounts });
  return { ...q, accounts: (q.data?.financialAccounts ?? []).filter((a) => a.isActive && kinds.includes(a.kind)) };
}

function useDone(onDone: () => void, message: string) {
  const qc = useQueryClient();
  return () => { toast.success(message); void qc.invalidateQueries({ queryKey: ["finance"] }); onDone(); };
}

const amountOk = (v: string) => v.trim() !== "" && Number(v) > 0;
/** Everyday costs, most common first. The rest of the chart (depreciation, payroll, adjustments…) is booked by the
 * system or from its own page. */

/** Date and note: the rarely-changed details, after the choices. */
function DateAndNote({ idPrefix, date, onDate, note, onNote, noteLabel, notePlaceholder, noteRequired }: { idPrefix: string; date: string; onDate: (v: string) => void; note: string; onNote: (v: string) => void; noteLabel: string; notePlaceholder: string; noteRequired?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
      <Field htmlFor={`${idPrefix}-note`} label={noteLabel} required={noteRequired}><Input id={`${idPrefix}-note`} value={note} onChange={(e) => onNote(e.target.value)} placeholder={notePlaceholder} maxLength={300} /></Field>
      <Field htmlFor={`${idPrefix}-date`} label="Date"><Input id={`${idPrefix}-date`} type="date" value={date} max={today()} onChange={(e) => onDate(e.target.value)} /></Field>
    </div>
  );
}

function Actions({ onCancel, disabled, loading, label }: { onCancel: () => void; disabled: boolean; loading: boolean; label: string }) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
      <Button type="button" variant="outline" className="rounded-full" onClick={onCancel}>Cancel</Button>
      <Button type="submit" size="lg" className="rounded-full sm:min-w-40" disabled={disabled} loading={loading} data-testid="quick-add-save">{label}</Button>
    </div>
  );
}

function OwnerMoneyForm({ into, onDone }: { into: boolean; onDone: () => void }) {
  const money = useMoneyAccounts(into ? [...PAYING, "AD_PLATFORM"] : PAYING);
  const choices = into ? money.accounts : money.accounts.filter((a) => a.currentBalance > 0);
  const [amount, setAmount] = useState("");
  const [account, setAccount] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const done = useDone(onDone, into ? "Money put in recorded" : "Money taken out recorded");
  const valid = amountOk(amount) && account;
  const save = useMutation({
    mutationFn: () => {
      const body = { kind: into ? ("INVEST" as const) : ("WITHDRAW" as const), financialAccountId: account, amount: Number(amount), date, note: note.trim() || null };
      return financeApi.ownerMoney(body, idempotencyKeyFor("quick-add:owner-money", body));
    },
    onSuccess: done,
    onError: (e) => toast.error(getErrorMessage(e, "That couldn't be recorded")),
  });
  return (
    <form className="space-y-6 max-sm:space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
      <AmountInput id="qo-amount" value={amount} onChange={setAmount} autoFocus />
      <AccountChips
        label={into ? "Put into" : "Taken from"}
        accounts={choices}
        value={account}
        onChange={setAccount}
        showBalance={!into}
        empty={into ? "Add a cash box, bank or bKash in Money accounts first." : "No account has money in it right now."}
        testId="qo-account"
      />
      <DateAndNote idPrefix="qo" date={date} onDate={setDate} note={note} onNote={setNote} noteLabel="Note" notePlaceholder={into ? "e.g. for the new cap batch" : "e.g. personal use"} />
      <Actions onCancel={onDone} disabled={!valid} loading={save.isPending} label="Record" />
    </form>
  );
}

function PayPartnerForm({ partners, initialId, onDone }: { partners: NonNullable<OwnerHome["people"]>["partners"]; initialId?: string; onDone: () => void }) {
  const money = useMoneyAccounts(PAYING);
  // What can be paid now (owed less payments waiting for approval); an advance beyond it is made from Owner & partners.
  const [id, setId] = useState(initialId ?? partners.find((p) => p.available > 0)?.id ?? partners[0]?.id ?? "");
  const partner = partners.find((p) => p.id === id);
  const [amount, setAmount] = useState(partner && partner.available > 0 ? String(partner.available) : "");
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("BKASH");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const done = useDone(onDone, `Paid ${partner?.name ?? "partner"}`);
  const tooMuch = partner ? Number(amount) > partner.available : false;
  const valid = partner && amountOk(amount) && !tooMuch && account;
  const save = useMutation({
    mutationFn: () => {
      const body = { fromFinancialAccountId: account, amount: Number(amount), paymentDate: date, method, note: note.trim() || null };
      return financeApi.payPartner(id, body, idempotencyKeyFor(partnerPaymentScope(id), body));
    },
    onSuccess: () => { settleIdempotencyKey(partnerPaymentScope(id)); done(); },
    onError: (e) => toast.error(getErrorMessage(e, "The payment couldn't be recorded")),
  });
  return (
    <form className="space-y-6 max-sm:space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
      {partners.length > 1 && (
        <ChoiceChips
          label="Partner"
          value={id}
          onChange={(v) => { setId(v); const p = partners.find((x) => x.id === v); setAmount(p && p.available > 0 ? String(p.available) : ""); }}
          options={partners.map((p) => ({ value: p.id, label: p.name, hint: p.available > 0 ? `can be paid ${formatPrice(p.available)}` : "nothing to pay now" }))}
        />
      )}
      <AmountInput
        id="qp-amount"
        label={partner ? `Pay ${partner.name}` : "Amount"}
        value={amount}
        onChange={setAmount}
        error={tooMuch ? "More than can be paid now — pay an advance from Owner & partners" : undefined}
      />
      {partner && (
        <p className="-mt-3 text-center text-sm text-fg-muted">
          <UiText>{partner.available > 0 ? `Can be paid now: ${formatPrice(partner.available)}${partner.pending > 0 ? ` (${formatPrice(partner.pending)} waiting for approval)` : ""}` : "Nothing can be paid right now — shares are added when each month ends"}</UiText>
        </p>
      )}
      <AccountChips label="Paid from" accounts={money.accounts.filter((a) => a.currentBalance > 0)} value={account} onChange={setAccount} empty="No account has money in it right now." testId="qp-account" />
      <ChoiceChips label="How" value={method} onChange={setMethod} options={METHOD.map((m) => ({ value: m.value, label: m.label }))} />
      <DateAndNote idPrefix="qp" date={date} onDate={setDate} note={note} onNote={setNote} noteLabel="Note" notePlaceholder="e.g. October share" />
      <Actions onCancel={onDone} disabled={!valid} loading={save.isPending} label="Pay" />
    </form>
  );
}

function TransferSheet({ onClose }: { onClose: () => void }) {
  const q = useQuery({ queryKey: financeApi.financeKeys.accounts(), queryFn: financeApi.listFinancialAccounts });
  if (!q.data) {
    return (
      <Modal open onClose={onClose} title="Move money" widthClassName="max-w-lg">
        {q.isError ? <p className="text-sm text-danger-fg">{getErrorMessage(q.error, "Your money accounts couldn't be loaded")}</p> : <Skeleton className="h-40 w-full rounded-2xl" />}
      </Modal>
    );
  }
  return <MoneyMovementDialog kind="TRANSFER" accounts={q.data.financialAccounts} onClose={onClose} />;
}

/** Pay a supplier: pick who (most owed first), then the supplier payment form their account page uses. */
function PickSupplier({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const ageing = useQuery({ queryKey: purchasingApi.payablesKeys.ageing(), queryFn: purchasingApi.payablesAgeing });
  const [account, setAccount] = useState<SupplierAccount | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const owed = (ageing.data?.suppliers ?? []).filter((s) => s.balance >= 1).sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);

  async function open(id: string) {
    setOpening(id);
    try {
      setAccount(await qc.fetchQuery({ queryKey: purchasingApi.supplierAccountKey(id), queryFn: () => purchasingApi.getSupplierAccount(id), staleTime: 0 }));
    } catch (e) {
      toast.error(getErrorMessage(e, "That supplier's bills couldn't be opened"));
    } finally {
      setOpening(null);
    }
  }

  if (account) {
    return (
      <SupplierPaymentModal
        account={account}
        onClose={onClose}
        onDone={() => { void qc.invalidateQueries({ queryKey: purchasingApi.payablesKeys.all }); void qc.invalidateQueries({ queryKey: ["finance"] }); onClose(); }}
      />
    );
  }
  if (ageing.isError) return <p className="text-sm text-danger-fg">{getErrorMessage(ageing.error, "Suppliers couldn't be loaded")}</p>;
  if (!ageing.data) return <Skeleton className="h-40 w-full rounded-2xl" />;
  if (!owed.length) return <p className="liquid px-5 py-4 text-sm text-fg-muted" data-testid="quick-add-no-suppliers"><UiText>You don&apos;t owe any supplier right now.</UiText></p>;
  return (
    <ul className="liquid divide-y divide-line-subtle overflow-hidden" data-testid="quick-add-suppliers">
      {owed.map((s) => (
        <li key={s.supplier.id}>
          <button type="button" disabled={opening !== null} onClick={() => void open(s.supplier.id)} className="flex min-h-14 w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-white/60 disabled:opacity-60">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-fg">{s.supplier.displayName}</span>
              <span className={s.overdue >= 1 ? "block text-xs text-danger-fg" : "block text-xs text-fg-muted"}><UiText>{s.overdue >= 1 ? `${formatPrice(s.overdue)} overdue` : "Not due yet"}</UiText></span>
            </span>
            <span className="tabular-nums text-fg"><UiText>{opening === s.supplier.id ? "Opening…" : formatPrice(s.balance)}</UiText></span>
          </button>
        </li>
      ))}
    </ul>
  );
}
