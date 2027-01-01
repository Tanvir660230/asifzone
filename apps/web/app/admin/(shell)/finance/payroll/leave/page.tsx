"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2, Users } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { chipBase, chipOff, chipOn } from "@/components/admin/filters/chip-styles";
import { EmptyState } from "@/components/admin/empty-state";
import { ListPage } from "@/components/admin/patterns/list-page";
import { PermissionState } from "@/components/admin/permission-state";
import { LeaveModal, dayCount } from "@/components/admin/staff/leave-modal";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import type { LeaveDecision, LeaveRequest, LeaveRule, LeaveStatus, LeaveYear } from "@/lib/api/finance";
import { formatBookDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const STATUS: Record<LeaveStatus, { label: string; variant: "success" | "warning" | "outline" }> = {
  PENDING: { label: "Waiting", variant: "warning" },
  APPROVED: { label: "Approved", variant: "success" },
  REFUSED: { label: "Refused", variant: "outline" },
  CANCELLED: { label: "Cancelled", variant: "outline" },
};
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** The week as the store reads it: Saturday first. */
const WEEK = [6, 0, 1, 2, 3, 4, 5];
const range = (r: LeaveRequest) => (r.fromDate === r.toDate ? formatBookDate(r.fromDate) : `${formatBookDate(r.fromDate)} to ${formatBookDate(r.toDate)}`);

/**
 * Staff › Leave: what is waiting for an answer, what each person has left of the year's paid leave, the year's leave,
 * and the store's own rule (paid days a year, weekly day off, holidays). Approved days go to Attendance by themselves.
 */
export default function LeavePage() {
  const { can, ready } = useCapabilities();
  const qc = useQueryClient();
  const allowed = can("finance.sensitive");
  const [wanted, setWanted] = useState<number>();
  const [adding, setAdding] = useState(false);
  const { confirm, dialog } = useConfirmDialog();
  const q = useQuery({ queryKey: financeApi.leaveKey(wanted), queryFn: () => financeApi.getLeave(wanted), enabled: allowed });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["finance"] });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: LeaveDecision }) => financeApi.decideLeave(id, decision),
    onSuccess: (r) => { toast.success(r.status === "APPROVED" ? "Saved" : STATUS[r.status].label); refresh(); },
    onError: (err) => toast.error(getErrorMessage(err, "The answer couldn't be saved")),
  });
  const cancel = async (r: LeaveRequest) => {
    if (await confirm(`${r.name}'s leave of ${range(r)} is taken off attendance. Days in a month whose pay is posted stay.`, { title: "Cancel this leave?", confirmLabel: "Cancel the leave" })) decide.mutate({ id: r.id, decision: "CANCEL" });
  };

  if (ready && !allowed) return <PermissionState icon={Users} page="Leave" />;
  const d = q.data;
  const waiting = d?.requests.filter((r) => r.status === "PENDING") ?? [];
  const rest = d?.requests.filter((r) => r.status !== "PENDING") ?? [];
  const busy = (r: LeaveRequest, decision: LeaveDecision) => decide.isPending && decide.variables?.id === r.id && decide.variables.decision === decision;

  return (
    <ListPage
      title="Leave"
      description="Approved days go to Attendance by themselves."
      className="space-y-6 max-sm:space-y-4"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/finance/payroll/attendance" className={buttonVariants({ variant: "outline", size: "sm" })}>Attendance</Link>
          <Button size="sm" onClick={() => setAdding(true)} disabled={!d?.people.length} data-testid="leave-add"><Plus className="h-4 w-4" aria-hidden="true" /> Add leave</Button>
        </div>
      }
    >
      {q.isLoading || !ready ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading"><Skeleton className="h-40 w-full rounded-xl" /><Skeleton className="h-40 w-full rounded-xl" /></div>
      ) : q.isError || !d ? (
        <Alert variant="danger" title="Leave couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>
      ) : (
        <>
          {waiting.length > 0 && (
            <section className="space-y-3" aria-label="Waiting for your answer">
              <h2 className="ui-subheading">Waiting for your answer</h2>
              <Card className="divide-y divide-line p-0">
                {waiting.map((r) => (
                  <LeaveRow key={r.id} r={r}>
                    <Button size="sm" variant="outline" className="max-sm:flex-1" loading={busy(r, "REFUSE")} disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "REFUSE" })} aria-label={`Refuse ${r.name}'s leave`}>Refuse</Button>
                    <Button size="sm" className="max-sm:flex-1" loading={busy(r, "APPROVE")} disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "APPROVE" })} aria-label={`Approve ${r.name}'s leave`} data-testid="leave-row-approve">Approve</Button>
                  </LeaveRow>
                ))}
              </Card>
            </section>
          )}

          <section className="space-y-3" aria-label="Leave by person">
            <div className="flex items-center justify-between gap-2">
              <h2 className="ui-subheading">Who has how much left</h2>
              <div className="flex items-center gap-1">
                <IconButton aria-label="The year before" variant="ghost" onClick={() => setWanted(d.year - 1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></IconButton>
                <span className="min-w-12 text-center text-sm font-medium tabular-nums text-fg">{d.year}</span>
                <IconButton aria-label="The year after" variant="ghost" onClick={() => setWanted(d.year + 1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></IconButton>
              </div>
            </div>
            {d.people.length ? (
              <Card className="divide-y divide-line p-0">
                {d.people.map((p) => (
                  <div key={p.employeeId} className="flex items-center justify-between gap-4 px-4 py-3" data-testid="leave-person">
                    <div className="min-w-0">
                      <Link href={`/admin/finance/payroll/employees/${p.employeeId}`} className="font-medium text-fg underline-offset-4 hover:underline">{p.name}</Link>
                      <p className="mt-0.5 text-xs text-fg-muted">{[`${p.taken} taken`, p.booked ? `${p.booked} booked` : "", p.unpaid ? `${p.unpaid} unpaid` : "", p.working ? "" : "left the store"].filter(Boolean).join(" · ")}</p>
                    </div>
                    {p.left !== null && <p className={cn("shrink-0 text-sm font-semibold tabular-nums", p.left < 0 ? "text-warning-fg" : "text-fg")}>{p.left < 0 ? `${dayCount(-p.left)} over` : `${dayCount(p.left)} left`}</p>}
                  </div>
                ))}
              </Card>
            ) : (
              <EmptyState icon={Users} title={`Nobody worked here in ${d.year}`} description="Add your staff first, with the day each of them joined." action={<Link href="/admin/finance/payroll?view=employees" className={buttonVariants({ size: "sm" })}>Open the staff list</Link>} />
            )}
            {d.rule.paidLeaveDays === null && d.people.length > 0 && <p className="text-xs text-fg-muted">Set how many paid days a person gets in a year below, and what is left shows here.</p>}
          </section>

          <section className="space-y-3" aria-label="The year's leave">
            <h2 className="ui-subheading">Leave in {d.year}</h2>
            {rest.length ? (
              <Card className="divide-y divide-line p-0">
                {rest.map((r) => (
                  <LeaveRow key={r.id} r={r}>
                    {r.status === "APPROVED" && <Button size="sm" variant="ghost" disabled={decide.isPending} onClick={() => void cancel(r)} aria-label={`Cancel ${r.name}'s leave`}>Cancel</Button>}
                  </LeaveRow>
                ))}
              </Card>
            ) : (
              <p className="text-sm text-fg-muted">No leave recorded for {d.year}.</p>
            )}
          </section>

          <Holidays d={d} onChanged={refresh} />
          <Rules key={`${d.rule.paidLeaveDays}`} rule={d.rule} onChanged={refresh} />
        </>
      )}
      {adding && <LeaveModal onClose={() => setAdding(false)} />}
      {dialog}
    </ListPage>
  );
}

function LeaveRow({ r, children }: { r: LeaveRequest; children?: React.ReactNode }) {
  const status = STATUS[r.status];
  return (
    <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid="leave-row">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-fg">{r.name}</span>
          <Badge variant={status.variant}>{status.label}</Badge>
          {r.type === "UNPAID_LEAVE" && <Badge variant="outline">Unpaid</Badge>}
        </p>
        <p className="mt-0.5 text-sm text-fg-muted">{range(r)} · {dayCount(r.days)}</p>
        {r.reason && <p className="mt-0.5 break-words text-sm text-fg-muted">{r.reason}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

function Holidays({ d, onChanged }: { d: LeaveYear; onChanged: () => void }) {
  const [form, setForm] = useState({ date: "", name: "" });
  const add = useMutation({
    mutationFn: () => financeApi.addHoliday({ date: form.date, name: form.name.trim() }),
    onSuccess: () => { setForm({ date: "", name: "" }); toast.success("Holiday added"); onChanged(); },
    onError: (err) => toast.error(getErrorMessage(err, "The holiday couldn't be added")),
  });
  const remove = useMutation({
    mutationFn: (id: string) => financeApi.removeHoliday(id),
    onSuccess: () => { toast.success("Holiday removed"); onChanged(); },
    onError: (err) => toast.error(getErrorMessage(err, "The holiday couldn't be removed")),
  });
  return (
    <section className="space-y-3" aria-label="Holidays" data-testid="leave-holidays">
      <div>
        <h2 className="ui-subheading">Holidays</h2>
        <p className="text-sm text-fg-muted">Days the whole store is closed. Leave over a holiday doesn&apos;t use up a leave day.</p>
      </div>
      <Card className="divide-y divide-line p-0">
        {d.holidays.map((h) => (
          <div key={h.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm" data-testid="leave-holiday">
            <span className="min-w-0"><span className="font-medium text-fg">{h.name}</span> <span className="text-fg-muted">{formatBookDate(h.date)}</span></span>
            <IconButton aria-label={`Remove ${h.name}`} variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(h.id)}><Trash2 className="h-4 w-4" aria-hidden="true" /></IconButton>
          </div>
        ))}
        <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); if (form.date && form.name.trim()) add.mutate(); }}>
          <Field htmlFor="holiday-date" label="Day"><Input id="holiday-date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field htmlFor="holiday-name" label="Name" className="min-w-40 flex-1"><Input id="holiday-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Eid-ul-Fitr" maxLength={80} /></Field>
          <Button type="submit" variant="outline" className="max-sm:w-full" loading={add.isPending} disabled={!form.date || !form.name.trim()} data-testid="holiday-add"><CalendarDays className="h-4 w-4" aria-hidden="true" /> Add holiday</Button>
        </form>
      </Card>
    </section>
  );
}

function Rules({ rule, onChanged }: { rule: LeaveRule; onChanged: () => void }) {
  const [days, setDays] = useState(rule.paidLeaveDays === null ? "" : String(rule.paidLeaveDays));
  const text = days.trim();
  const error = text && !(/^\d{1,3}$/.test(text) && Number(text) <= 366) ? "A number of days, like 14" : undefined;
  const value = text ? Number(text) : null;
  const save = useMutation({
    mutationFn: (body: Partial<LeaveRule>) => financeApi.updateLeaveRule(body),
    onSuccess: () => { toast.success("Rule saved"); onChanged(); },
    onError: (err) => toast.error(getErrorMessage(err, "The rule couldn't be saved")),
  });
  return (
    <section className="space-y-3" aria-label="Your store's leave rule" data-testid="leave-rules">
      <h2 className="ui-subheading">Your store&apos;s leave rule</h2>
      <Card className="divide-y divide-line p-0">
        <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); if (!error && value !== rule.paidLeaveDays) save.mutate({ paidLeaveDays: value }); }}>
          <Field htmlFor="leave-days" label="Paid leave for each person in a year" hint="Days, January to December. Leave it empty to set no number." error={error} className="min-w-0 flex-1"><Input id="leave-days" inputMode="numeric" className="max-w-32 tabular-nums" value={days} onChange={(e) => setDays(e.target.value)} /></Field>
          <Button type="submit" variant="outline" className="max-sm:w-full" loading={save.isPending && save.variables?.paidLeaveDays !== undefined} disabled={Boolean(error) || value === rule.paidLeaveDays || save.isPending} data-testid="leave-days-save">Save</Button>
        </form>
        <div className="space-y-2 p-4">
          <p className="text-sm font-medium text-fg" id="leave-weekly">Closed every week on</p>
          <div role="group" aria-labelledby="leave-weekly" className="flex flex-wrap gap-2">
            {WEEK.map((w) => {
              const on = rule.weeklyOffDays.includes(w);
              return <button key={w} type="button" aria-pressed={on} disabled={save.isPending} onClick={() => save.mutate({ weeklyOffDays: on ? rule.weeklyOffDays.filter((x) => x !== w) : [...rule.weeklyOffDays, w] })} className={cn(chipBase, on ? chipOn : chipOff)}>{WEEKDAYS[w]}</button>;
            })}
          </div>
          <p className="text-xs text-fg-muted">Counts for leave you add from now on. Leave already approved stays as it is.</p>
        </div>
      </Card>
    </section>
  );
}
