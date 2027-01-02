"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import { formatPrice } from "@/lib/format";
import { payMonthLabel } from "./adjustment-modal";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const today = () => new Date().toLocaleDateString("en-CA");
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random()}`);
const addMonths = (key: string, n: number) => {
  const i = Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
};
const AMOUNT = /^\d+(\.\d{1,2})?$/;

/**
 * Give an advance or a loan (human-use track step 3): the money leaves a money account now and each month's pay takes
 * it back — all from one month, or an instalment a month from a first month. Whatever is still owed shows on the page.
 */
export function AdvanceModal({ employee, onClose }: { employee: { id: string; name: string }; onClose: () => void }) {
  const say = useUiWords();
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ["finance", "financial-accounts"], queryFn: financeApi.listFinancialAccounts });
  const paying = (accounts.data?.financialAccounts ?? []).filter((a) => a.isActive && ["CASH", "BANK", "MOBILE_WALLET"].includes(a.kind));
  const [key] = useState(newKey);
  const [way, setWay] = useState<"once" | "monthly">("once");
  const [form, setForm] = useState({ amount: "", givenOn: today(), from: "", instalment: "", firstPeriodKey: today().slice(0, 7), note: "" });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const from = form.from || (paying.length === 1 ? paying[0]!.id : "");
  const amount = form.amount.trim();
  const instalment = form.instalment.trim();
  const amountError = amount && !(AMOUNT.test(amount) && Number(amount) > 0) ? "An amount like 5000" : undefined;
  const instalmentError = way === "monthly" && instalment ? (!(AMOUNT.test(instalment) && Number(instalment) > 0) ? "An amount like 1000" : Number(instalment) > Number(amount || 0) ? "Not more than the advance" : undefined) : undefined;
  const valid = Boolean(amount) && !amountError && Boolean(from) && Boolean(form.givenOn) && /^\d{4}-\d{2}$/.test(form.firstPeriodKey) && (way === "once" || (Boolean(instalment) && !instalmentError));
  const months = valid && way === "monthly" ? Math.ceil(Number(amount) / Number(instalment)) : 1;
  const save = useMutation({
    mutationFn: () => financeApi.giveAdvance({ employeeId: employee.id, amount: Number(amount), fromFinancialAccountId: from, givenOn: form.givenOn, instalment: way === "monthly" ? Number(instalment) : null, firstPeriodKey: form.firstPeriodKey, note: form.note }, key),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["finance"] });
      toast.success(r.status === "AWAITING_APPROVAL" ? "Saved — the payment is waiting for approval" : fill(say("{amount} given to {name}"), { amount: formatPrice(r.amount), name: employee.name }));
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err, "The advance couldn't be saved")),
  });
  return (
    <Modal open onClose={onClose} title={fill(say("Give an advance to {name}"), { name: employee.name })} description="The money leaves the account now. Their pay takes it back." widthClassName="max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!valid || save.isSuccess} onClick={() => save.mutate()} data-testid="advance-save">Give advance</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field htmlFor="adv-amount" label="Amount" required error={amountError}><Input id="adv-amount" inputMode="decimal" className="tabular-nums" value={form.amount} onChange={set("amount")} autoFocus /></Field>
        <Field htmlFor="adv-date" label="Given on" required><Input id="adv-date" type="date" value={form.givenOn} max={today()} onChange={set("givenOn")} /></Field>
        <Field htmlFor="adv-from" label="Paid from" required className="sm:col-span-2" error={accounts.isError ? "The money accounts couldn't be loaded" : !accounts.isLoading && !paying.length ? "Add a cash, bank or wallet account first" : undefined}>
          <Select id="adv-from" value={from} onChange={set("from")} disabled={accounts.isLoading}>
            <option value=""><UiText>{accounts.isLoading ? "Loading…" : "Choose an account"}</UiText></option>
            {paying.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
        <div className="space-y-1.5 sm:col-span-2">
          <p className="text-sm font-medium text-fg"><UiText>Take it back</UiText></p>
          <SegmentedControl aria-label={say("Take it back")} options={[{ value: "once" as const, label: "From one month's pay" }, { value: "monthly" as const, label: "A little every month" }]} value={way} onChange={setWay} />
        </div>
        {way === "monthly" && <Field htmlFor="adv-inst" label="Each month" required error={instalmentError}><Input id="adv-inst" inputMode="decimal" className="tabular-nums" value={form.instalment} onChange={set("instalment")} /></Field>}
        <Field htmlFor="adv-first" label={way === "monthly" ? "Starting with the pay of" : "From the pay of"} required><Input id="adv-first" type="month" value={form.firstPeriodKey} onChange={set("firstPeriodKey")} /></Field>
        <Field htmlFor="adv-note" label="Note" className="sm:col-span-2"><Input id="adv-note" value={form.note} onChange={set("note")} maxLength={200} /></Field>
        {valid && (
          <div className="sm:col-span-2" data-testid="advance-summary">
            <Alert variant="neutral" icon={false}>
              {way === "monthly"
                ? fill(say("{amount} comes off each month's pay, {from} to {to}. Months: {count}."), { amount: formatPrice(Number(instalment)), from: payMonthLabel(form.firstPeriodKey), to: payMonthLabel(addMonths(form.firstPeriodKey, months - 1)), count: months })
                : fill(say("{amount} comes off the pay of {month}."), { amount: formatPrice(Number(amount)), month: payMonthLabel(form.firstPeriodKey) })}
              {" "}<UiText>If a month&apos;s pay is too small, the rest moves to the next month.</UiText>
            </Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}
