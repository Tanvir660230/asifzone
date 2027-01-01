"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import type { LeaveType } from "@/lib/api/finance";

const todayKey = () => new Date().toLocaleDateString("en-CA");
export const dayCount = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/**
 * Leave for one person: who, paid or unpaid, the first and last day. "Approve" marks the days at once; "Save as asked"
 * keeps it waiting on the Leave page. The server leaves out the days the store is closed.
 */
export function LeaveModal({ employee, onClose }: { employee?: { id: string; name: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ employeeId: employee?.id ?? "", type: "LEAVE" as LeaveType, fromDate: todayKey(), toDate: "", reason: "" });
  const toDate = form.toDate || form.fromDate;
  const year = Number(form.fromDate.slice(0, 4)) || undefined;
  const q = useQuery({ queryKey: financeApi.leaveKey(year), queryFn: () => financeApi.getLeave(year), enabled: Boolean(year) });
  const person = q.data?.people.find((p) => p.employeeId === form.employeeId);
  const dateError = form.toDate && form.toDate < form.fromDate ? "On or after the first day" : undefined;
  const valid = Boolean(form.employeeId && form.fromDate) && !dateError;
  const save = useMutation({
    mutationFn: (approve: boolean) => financeApi.askLeave({ employeeId: form.employeeId, type: form.type, fromDate: form.fromDate, toDate, reason: form.reason.trim() || undefined, approve }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["finance"] });
      toast.success(r.status === "APPROVED" ? `Leave approved: ${dayCount(r.days)}` : `Saved. ${dayCount(r.days)} waiting for your answer`);
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err, "The leave couldn't be saved")),
  });
  const press = (approve: boolean) => save.mutate(approve);
  return (
    <Modal open onClose={onClose} title={employee ? `Leave for ${employee.name}` : "Add leave"} widthClassName="max-w-md"
      footer={<><Button variant="outline" loading={save.isPending && !save.variables} disabled={!valid || save.isPending} onClick={() => press(false)} data-testid="leave-ask">Save as asked</Button><Button loading={save.isPending && save.variables} disabled={!valid || save.isPending} onClick={() => press(true)} data-testid="leave-approve">Approve</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        {!employee && (
          <Field htmlFor="leave-who" label="Who" required className="col-span-2">
            <Select id="leave-who" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
              <option value="">{q.isLoading ? "Loading…" : "Choose…"}</option>
              {q.data?.people.filter((p) => p.working).map((p) => <option key={p.employeeId} value={p.employeeId}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        <div className="col-span-2">
          <SegmentedControl aria-label="Kind of leave" value={form.type} onChange={(type) => setForm({ ...form, type })} options={[{ value: "LEAVE", label: "Paid leave" }, { value: "UNPAID_LEAVE", label: "Unpaid leave" }]} />
          {form.type === "LEAVE" && person && person.left !== null && (
            <p className={person.left > 0 ? "mt-1.5 text-xs text-fg-muted" : "mt-1.5 text-xs font-medium text-warning-fg"} data-testid="leave-left">{person.left > 0 ? `${dayCount(person.left)} of paid leave left in ${year}` : `No paid leave left in ${year}. You can still approve it.`}</p>
          )}
        </div>
        <Field htmlFor="leave-from" label="First day" required><Input id="leave-from" type="date" value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value })} /></Field>
        <Field htmlFor="leave-to" label="Last day" error={dateError}><Input id="leave-to" type="date" min={form.fromDate} value={toDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} /></Field>
        <Field htmlFor="leave-reason" label="Reason" hint="Optional. Days the store is closed are not counted." className="col-span-2"><Input id="leave-reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={200} /></Field>
      </div>
    </Modal>
  );
}
