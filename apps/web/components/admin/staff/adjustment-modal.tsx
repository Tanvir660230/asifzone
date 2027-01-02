"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import { formatPrice } from "@/lib/format";
import { useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

export const payMonthLabel = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const thisMonth = () => new Date().toLocaleDateString("en-CA").slice(0, 7);

/**
 * Give a bonus or take a one-time deduction (human-use track step 3): an amount, the month whose pay it goes with and a
 * note. It is its own record — it enters that month's payslip by itself and never changes the monthly salary.
 * `employee` omitted = a bonus for everyone who works that month.
 */
export function AdjustmentModal({ type, employee, onClose }: { type: "BONUS" | "DEDUCTION"; employee?: { id: string; name: string }; onClose: () => void }) {
  const say = useUiWords();
  const qc = useQueryClient();
  const [form, setForm] = useState({ amount: "", periodKey: thisMonth(), note: "" });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const amount = form.amount.trim();
  const amountError = amount && !(/^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0) ? "An amount like 2000" : undefined;
  const valid = Boolean(amount) && !amountError && /^\d{4}-\d{2}$/.test(form.periodKey);
  const bonus = type === "BONUS";
  const who = employee ? employee.name : "everyone";
  const save = useMutation({
    mutationFn: () => financeApi.giveAdjustment({ type, ...(employee ? { employeeId: employee.id } : { everyone: true }), amount: Number(amount), periodKey: form.periodKey, note: form.note }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["finance"] });
      const n = r.adjustments.length;
      toast.success(employee ? fill(bonus ? say("Bonus of {amount} saved for {month}") : say("Deduction of {amount} saved for {month}"), { amount: formatPrice(Number(amount)), month: payMonthLabel(form.periodKey) }) : say(`Bonus saved for ${n} ${n === 1 ? "person" : "people"}`));
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err, bonus ? "The bonus couldn't be saved" : "The deduction couldn't be saved")),
  });
  return (
    <Modal open onClose={onClose} title={bonus ? fill(say("Give a bonus to {name}"), { name: who }) : fill(say("Deduct from {name}'s pay"), { name: who })} widthClassName="max-w-md"
      description={bonus ? "Paid with that month's salary. The monthly salary stays as it is." : "Taken from that month's salary, once."}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate()} data-testid="adjustment-save">{bonus ? "Give bonus" : "Deduct"}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field htmlFor="adj-amount" label={employee ? "Amount" : "Amount for each person"} required error={amountError}><Input id="adj-amount" inputMode="decimal" className="tabular-nums" value={form.amount} onChange={set("amount")} autoFocus /></Field>
        <Field htmlFor="adj-month" label="With the pay of" required><Input id="adj-month" type="month" value={form.periodKey} onChange={set("periodKey")} /></Field>
        <Field htmlFor="adj-note" label={bonus ? "What for" : "Reason"} hint={bonus ? "For example “Eid bonus”." : "For example “Broken iron”."} className="sm:col-span-2"><Input id="adj-note" value={form.note} onChange={set("note")} maxLength={200} /></Field>
      </div>
    </Modal>
  );
}
