"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, ChevronLeft, ChevronRight, Users } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl } from "@/components/ui/tabs";
import { Table, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/admin/empty-state";
import { ListPage } from "@/components/admin/patterns/list-page";
import { PermissionState } from "@/components/admin/permission-state";
import { payMonthLabel } from "@/components/admin/staff/adjustment-modal";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import type { AttendanceDay, AttendanceStatus, PayrollRule } from "@/lib/api/finance";

const todayKey = () => new Date().toLocaleDateString("en-CA");
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const dayLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
type Mark = AttendanceStatus | "NONE";
const MARK_TONE: Record<AttendanceStatus, "success" | "danger" | "info" | "warning"> = { PRESENT: "success", ABSENT: "danger", LEAVE: "info", UNPAID_LEAVE: "warning" };
const MARKS: Array<{ value: Mark; label: string }> = [{ value: "PRESENT", label: "Present" }, { value: "ABSENT", label: "Absent" }, { value: "LEAVE", label: "Leave" }, { value: "UNPAID_LEAVE", label: "Unpaid" }];

/**
 * Staff › Attendance (human-use track step 4): one day, everyone who works that day, one tap each — saved as it is
 * tapped. Below it the month so far, and the store's own rule for which days are not paid (read when the month's pay
 * run is started).
 */
export default function AttendancePage() {
  const { can, ready } = useCapabilities();
  const qc = useQueryClient();
  const [date, setDate] = useState(todayKey);
  const allowed = can("finance.sensitive");
  const day = useQuery({ queryKey: financeApi.attendanceKeys.day(date), queryFn: () => financeApi.getAttendanceDay(date), enabled: allowed });
  const month = date.slice(0, 7);
  const summary = useQuery({ queryKey: financeApi.attendanceKeys.month(month), queryFn: () => financeApi.getAttendanceSummary(month), enabled: allowed });
  const mark = useMutation({
    mutationFn: (marks: Array<{ employeeId: string; status: AttendanceStatus | null }>) => financeApi.markAttendance(date, marks),
    // the tap shows at once; the server's answer replaces it, a refusal puts the day back
    onMutate: async (marks) => {
      await qc.cancelQueries({ queryKey: financeApi.attendanceKeys.day(date) });
      const before = qc.getQueryData<AttendanceDay>(financeApi.attendanceKeys.day(date));
      if (before) qc.setQueryData<AttendanceDay>(financeApi.attendanceKeys.day(date), { ...before, people: before.people.map((p) => { const m = marks.find((x) => x.employeeId === p.employeeId); return m ? { ...p, status: m.status } : p; }) });
      return { before };
    },
    onSuccess: (d) => { qc.setQueryData(financeApi.attendanceKeys.day(date), d); void qc.invalidateQueries({ queryKey: financeApi.attendanceKeys.month(month) }); },
    onError: (err, _marks, ctx) => { if (ctx?.before) qc.setQueryData(financeApi.attendanceKeys.day(date), ctx.before); toast.error(getErrorMessage(err, "The attendance couldn't be saved")); },
  });
  const rule = useMutation({
    mutationFn: (body: Partial<PayrollRule>) => financeApi.updatePayrollRule(body),
    onSuccess: () => { toast.success("Rule saved"); void qc.invalidateQueries({ queryKey: ["finance", "payroll", "attendance"] }); },
    onError: (err) => toast.error(getErrorMessage(err, "The rule couldn't be saved")),
  });

  if (ready && !allowed) return <PermissionState icon={Users} page="Attendance" />;
  const d = day.data;
  const today = d?.today ?? todayKey();
  const locked = Boolean(d?.locked);
  const unmarked = d?.people.filter((p) => !p.status) ?? [];
  const t = d?.totals;
  const live = d ? { present: d.people.filter((p) => p.status === "PRESENT").length, absent: d.people.filter((p) => p.status === "ABSENT").length, leave: d.people.filter((p) => p.status === "LEAVE" || p.status === "UNPAID_LEAVE").length, unmarked: unmarked.length } : null;

  return (
    <ListPage
      title="Attendance"
      description="Mark each person once a day. It is saved as you tap."
      className="space-y-6 max-sm:space-y-4"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/finance/payroll/leave" className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="open-leave">Leave</Link>
          <Link href="/admin/finance/payroll?view=employees" className={buttonVariants({ variant: "outline", size: "sm" })}>Staff list</Link>
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <IconButton aria-label="The day before" variant="outline" onClick={() => setDate(shift(date, -1))}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></IconButton>
        <Input type="date" aria-label="Day" className="w-auto" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value > today ? today : e.target.value)} />
        <IconButton aria-label="The day after" variant="outline" disabled={date >= today} onClick={() => setDate(shift(date, 1))}><ChevronRight className="h-4 w-4" aria-hidden="true" /></IconButton>
        {date !== today && <Button size="sm" variant="ghost" onClick={() => setDate(today)}>Today</Button>}
        <Button size="sm" variant="outline" className="ml-auto" disabled={!unmarked.length || locked || mark.isPending} onClick={() => mark.mutate(unmarked.map((p) => ({ employeeId: p.employeeId, status: "PRESENT" as const })))} data-testid="attendance-all-present">
          {unmarked.length && t && unmarked.length < t.people ? "Mark the rest present" : "Mark all present"}
        </Button>
      </div>

      <section className="space-y-3" aria-label={dayLabel(date)}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="ui-subheading">{dayLabel(date)}</h2>
          {live && t && t.people > 0 && <p className="text-sm text-fg-muted" data-testid="attendance-totals">{live.present} present · {live.absent} absent · {live.leave} on leave{live.unmarked ? ` · ${live.unmarked} not marked` : ""}</p>}
        </div>
        {d?.closed && <Alert variant="info" title={d.closed}>The store is closed on this day. Mark only who worked.</Alert>}
        {d?.locked && <Alert variant="info" title={`${payMonthLabel(month)} is closed`}>Pay for this month is posted ({d.locked}), so its attendance can no longer change.</Alert>}
        {day.isLoading ? (
          <Skeleton className="h-56 w-full rounded-xl" />
        ) : day.isError || !d ? (
          <Alert variant="danger" title="The day couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => void day.refetch()}>Retry</Button>}>{getErrorMessage(day.error, "")}</Alert>
        ) : d.people.length ? (
          <Card className="divide-y divide-line p-0">
            {d.people.map((p) => (
              <div key={p.employeeId} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid="attendance-row">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/finance/payroll/employees/${p.employeeId}`} className="font-medium text-fg underline-offset-4 hover:underline">{p.name}</Link>
                    <Badge variant={p.status ? MARK_TONE[p.status] : "outline"} dot={!!p.status}>{p.status ? MARKS.find((m) => m.value === p.status)!.label : "Not marked"}</Badge>
                  </p>
                  <p className="mt-0.5 text-xs text-fg-muted">{[p.number, p.designation].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center">
                  <fieldset disabled={locked} className="min-w-0 max-w-full disabled:opacity-60 max-sm:w-full">
                    <SegmentedControl aria-label={`${p.name} on ${dayLabel(date)}`} size="md" className="max-sm:w-full max-sm:[&_button]:flex-1 max-sm:[&_button]:px-1" options={MARKS} value={p.status ?? "NONE"} onChange={(v) => v !== "NONE" && v !== p.status && mark.mutate([{ employeeId: p.employeeId, status: v }])} />
                  </fieldset>
                  {!locked && <Button size="sm" variant="ghost" className={p.status ? undefined : "invisible max-sm:hidden"} disabled={!p.status} onClick={() => mark.mutate([{ employeeId: p.employeeId, status: null }])} aria-label={`Clear ${p.name}'s mark`}>Clear</Button>}
                </div>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyState icon={CalendarCheck} title="Nobody works on this day" description="Add your staff first, with the day each of them joined." action={<Link href="/admin/finance/payroll?view=employees" className={buttonVariants({ size: "sm" })}>Open the staff list</Link>} />
        )}
      </section>

      <section className="space-y-3" aria-label="The month so far">
        <h2 className="ui-subheading">{payMonthLabel(month)} so far</h2>
        {summary.isLoading ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : summary.isError || !summary.data ? (
          <Alert variant="danger" title="The month couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => void summary.refetch()}>Retry</Button>}>{getErrorMessage(summary.error, "")}</Alert>
        ) : summary.data.people.length ? (
          <Card className="overflow-hidden p-0">
            <HScrollShadow>
              <Table>
                <TableHead><tr><TableHeaderCell>Employee</TableHeaderCell><TableHeaderCell align="right">Present</TableHeaderCell><TableHeaderCell align="right">Absent</TableHeaderCell><TableHeaderCell align="right">Leave</TableHeaderCell><TableHeaderCell align="right">Unpaid leave</TableHeaderCell><TableHeaderCell align="right">Not marked</TableHeaderCell><TableHeaderCell align="right">Days not paid</TableHeaderCell></tr></TableHead>
                <tbody>
                  {summary.data.people.map((p) => (
                    <TableRow key={p.employeeId} data-testid="attendance-month-row">
                      <TableCell><span className="font-medium text-fg">{p.name}</span> <span className="font-mono text-xs text-fg-muted">{p.number}</span></TableCell>
                      <TableCell align="right" className="tabular-nums">{p.present}</TableCell>
                      <TableCell align="right" className="tabular-nums">{p.absent}</TableCell>
                      <TableCell align="right" className="tabular-nums">{p.leave}</TableCell>
                      <TableCell align="right" className="tabular-nums">{p.unpaidLeave}</TableCell>
                      <TableCell align="right" className="tabular-nums text-fg-muted">{p.unmarked}</TableCell>
                      <TableCell align="right" className={p.daysCut > 0 ? "font-semibold tabular-nums text-warning-fg" : "tabular-nums text-fg-muted"}>{p.daysCut}</TableCell>
                    </TableRow>
                  ))}
                </tbody>
              </Table>
            </HScrollShadow>
          </Card>
        ) : (
          <p className="text-sm text-fg-muted">Nobody worked in this month.</p>
        )}
      </section>

      <section className="space-y-3" aria-label="Rules" data-testid="attendance-rules">
        <div>
          <h2 className="ui-subheading">Which days are not paid</h2>
          <p className="text-sm text-fg-muted">Your store&apos;s own rule. Days paid = days worked here − days not paid. A month&apos;s pay that is still a draft follows your marks and this rule at once; a posted month is closed.</p>
        </div>
        <Card className="divide-y divide-line p-0 text-sm">
          <RuleRow label="An unpaid leave day is not paid" checked={(d?.rule ?? summary.data?.rule)?.unpaidLeaveCutsPay ?? true} disabled={rule.isPending || (!d && !summary.data)} onChange={(v) => rule.mutate({ unpaidLeaveCutsPay: v })} />
          <RuleRow label="An absent day is not paid" checked={(d?.rule ?? summary.data?.rule)?.absentCutsPay ?? false} disabled={rule.isPending || (!d && !summary.data)} onChange={(v) => rule.mutate({ absentCutsPay: v })} />
        </Card>
      </section>
    </ListPage>
  );
}

function RuleRow({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="min-w-0 text-fg">{label}</span>
      <Switch aria-label={label} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  );
}
