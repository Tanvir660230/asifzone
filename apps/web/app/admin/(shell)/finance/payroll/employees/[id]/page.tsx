"use client";

import { useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, FileText, IdCard, Trash2, Upload, User, Users } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { RecordPage, RecordSection } from "@/components/admin/patterns/record-page";
import { OwnFieldsSection } from "@/components/admin/own-fields/own-fields-section";
import { PermissionState } from "@/components/admin/permission-state";
import { PrivateImage, openPrivateFile } from "@/components/admin/documents/private-file";
import { useCapabilities } from "@/hooks/use-capability";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import type { Employee, EmployeeAdvance, EmployeeFileKind, PayAdjustment, PrivateFile } from "@/lib/api/finance";
import { AdvanceModal } from "@/components/admin/staff/advance-modal";
import { AdjustmentModal, payMonthLabel } from "@/components/admin/staff/adjustment-modal";
import { formatBookDate, formatPrice } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";
const PICTURES = "image/jpeg,image/png,image/webp";
const MAX_BYTES = 8 * 1024 * 1024;
const sizeOf = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const ADJUSTMENT_STATE: Record<PayAdjustment["state"], { label: string; variant: "neutral" | "success" | "warning" | "info" }> = {
  WAITING: { label: "Waiting for the pay run", variant: "info" },
  IN_DRAFT: { label: "On the draft payslip", variant: "warning" },
  POSTED: { label: "Paid with salary", variant: "success" },
  CANCELLED: { label: "Cancelled", variant: "neutral" },
};
const ADVANCE_STATE: Record<EmployeeAdvance["status"], { label: string; variant: "neutral" | "success" | "warning" | "info" }> = {
  OWED: { label: "Being taken back", variant: "info" },
  REPAID: { label: "Cleared", variant: "success" },
  AWAITING_APPROVAL: { label: "Payment waiting for approval", variant: "warning" },
  VOID: { label: "Payment cancelled", variant: "neutral" },
};
/** 1990123456789 → "1990 1234 5678 9": read in fours, as it is on the card. */
const nidShown = (v: string) => v.replace(/(\d{4})(?=\d)/g, "$1 ");

/**
 * Staff › one employee (human-use track step 2, docs/project/ERP_HUMAN_AUDIT_2026-12-27.md §4): until now an employee
 * was a table row with Edit. This is their page — who they are, their national ID number and card, their papers and
 * what they are paid each month. Photos and papers are private files: read only through the API by an admin who may
 * see payroll (finance.sensitive), never by a public address.
 */
export default function EmployeePage() {
  const say = useUiWords();
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { can, ready } = useCapabilities();
  const allowed = can("finance.sensitive");
  const q = useQuery({ queryKey: financeApi.employeeKey(id), queryFn: () => financeApi.getEmployee(id), enabled: allowed, retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2 });
  const [editing, setEditing] = useState(false);
  const { confirm, dialog } = useConfirmDialog();
  const [adding, setAdding] = useState(false);
  const [adjusting, setAdjusting] = useState<"BONUS" | "DEDUCTION" | null>(null);
  const [advancing, setAdvancing] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: financeApi.employeeKey(id) });
    void qc.invalidateQueries({ queryKey: financeApi.payrollKeys.employees() });
  };
  const upload = useMutation({
    mutationFn: ({ kind, file, label }: { kind: EmployeeFileKind; file: File; label?: string }) => {
      if (file.size > MAX_BYTES) throw new Error("The file is larger than 8 MB");
      return financeApi.addEmployeeFile(id, kind, file, label);
    },
    onSuccess: () => { toast.success("Saved"); setAdding(false); refresh(); },
    onError: (err) => toast.error(getErrorMessage(err, "The file couldn't be saved")),
  });
  const remove = useMutation({
    mutationFn: (f: PrivateFile) => financeApi.removePrivateFile(f.id),
    onSuccess: () => { toast.success("Removed"); refresh(); },
    onError: (err) => toast.error(getErrorMessage(err, "The file couldn't be removed")),
  });
  const cancelAdjustment = useMutation({
    mutationFn: (a: PayAdjustment) => financeApi.cancelAdjustment(a.id),
    onSuccess: () => { toast.success("Cancelled"); void qc.invalidateQueries({ queryKey: ["finance"] }); },
    onError: (err) => toast.error(getErrorMessage(err, "It couldn't be cancelled")),
  });
  const askCancel = async (a: PayAdjustment) => {
    const what = fill(a.type === "BONUS" ? say("Cancel the bonus of {amount} for {month}?") : say("Cancel the deduction of {amount} for {month}?"), { amount: formatPrice(a.amount), month: payMonthLabel(a.periodKey) });
    if (await confirm(what, { confirmLabel: "Cancel it", title: a.type === "BONUS" ? "Cancel this bonus?" : "Cancel this deduction?" })) cancelAdjustment.mutate(a);
  };
  const setRemoving = async (f: PrivateFile) => {
    const name = f.label || (f.kind === "PHOTO" ? say("the photo") : f.kind === "NID_FRONT" ? say("the front of the ID card") : f.kind === "NID_BACK" ? say("the back of the ID card") : f.originalName);
    if (await confirm(fill(say("Remove {name}? It is deleted for good and can't be brought back."), { name }), { confirmLabel: "Remove", title: "Remove this file?" })) remove.mutate(f);
  };
  const back = { href: "/admin/finance/payroll?view=employees", label: "Staff" };

  if (ready && !allowed) return <PermissionState icon={Users} page="Staff" />;
  if (q.isError) {
    return <Alert variant="danger" loadFailed title={q.error instanceof ApiError && q.error.status === 404 ? "This employee isn't here" : "The employee couldn't be loaded"} action={<Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>;
  }
  if (!q.data) return <div className="space-y-4" aria-busy="true" aria-label={say("Loading")}><Skeleton className="h-16 w-72" /><Skeleton className="h-40 w-full rounded-xl" /><Skeleton className="h-40 w-full rounded-xl" /></div>;

  const { employee: e, files, adjustments, advances } = q.data;
  const owed = advances.filter((a) => a.status === "OWED").reduce((s, a) => s + a.balance, 0);
  const one = (kind: EmployeeFileKind) => files.find((f) => f.kind === kind) ?? null;
  const papers = files.filter((f) => f.kind === "CONTRACT" || f.kind === "OTHER");
  const busy = (kind: EmployeeFileKind) => upload.isPending && upload.variables?.kind === kind;
  const missing = [!e.nidNumber && "ID number", !one("NID_FRONT") && "ID card photo", !e.photoFileId && "photo", !e.phone && "phone"].filter(Boolean) as string[];

  return (
    <RecordPage
      back={back}
      title={
        <span className="flex items-center gap-3">
          <PrivateImage id={e.photoFileId} alt={fill(say("{name}'s photo"), { name: e.name })} className="h-14 w-14 shrink-0 rounded-full" fallback={<User className="h-6 w-6" aria-hidden="true" />} />
          <span className="min-w-0">{e.name}</span>
        </span>
      }
      subtitle={[e.number, e.designation, e.department, say(`joined ${formatBookDate(e.joinDate)}`)].filter(Boolean).join(" · ")}
      status={<Badge variant={e.status === "ACTIVE" ? "success" : "outline"}><UiText>{e.status === "ACTIVE" ? "Working" : `Left ${e.leaveDate ? formatBookDate(e.leaveDate) : ""}`}</UiText></Badge>}
      actions={<Button size="sm" onClick={() => setEditing(true)} data-testid="employee-edit">Edit details</Button>}
      aside={
        <>
          <RecordSection title="Pay each month" data-testid="employee-pay">
            <Card className="divide-y divide-line p-0 text-sm">
              {e.payItems.map((i) => (
                <Row key={i.componentId} label={i.name} value={i.amount !== null ? formatPrice(i.amount) : say(`${i.ratePct ?? ""}% of basic`)} />
              ))}
              {!e.payItems.length && <p className="px-4 py-3 text-fg-muted"><UiText>No salary set yet — use Edit details.</UiText></p>}
              {e.payItems.length > 0 && <Row label="Take-home each month" value={formatPrice(e.standard.net)} strong />}
            </Card>
            <p className="text-xs text-fg-muted"><UiText>Other lines of pay (allowances, deductions) are set in Payroll › Employees.</UiText></p>
          </RecordSection>
          {e.payoutDetails && (
            <RecordSection title="Paid to">
              <Card className="p-4 text-sm text-fg">{e.payoutDetails}</Card>
            </RecordSection>
          )}
        </>
      }
    >
      {missing.length > 0 && (
        <Alert variant="info" title="This profile isn't complete"><UiText>Still to add</UiText>: {missing.map(say).join(", ")}.</Alert>
      )}

      <RecordSection title="Personal details" data-testid="employee-personal">
        <Card className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2">
          <Fact label="Phone" value={e.phone} />
          <Fact label="National ID number" value={e.nidNumber ? <span className="tabular-nums">{nidShown(e.nidNumber)}</span> : null} />
          <Fact label="Address" value={e.address} className="sm:col-span-2" />
          <Fact label="Emergency contact" value={[e.emergencyContactName, e.emergencyContactPhone].filter(Boolean).join(" · ") || null} className="sm:col-span-2" />
          {e.notes && <Fact label="Notes" value={<span className="whitespace-pre-wrap">{e.notes}</span>} className="sm:col-span-2" />}
        </Card>
      </RecordSection>

      <OwnFieldsSection place="employees" recordId={e.id} canEdit />

      <RecordSection title="Photo and ID card" description="Kept private: only people who may see payroll can open them.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="employee-pictures">
          <PictureTile kind="PHOTO" label="Photo" icon={Camera} file={one("PHOTO")} busy={busy("PHOTO")} onPick={(file) => upload.mutate({ kind: "PHOTO", file })} onRemove={setRemoving} />
          <PictureTile kind="NID_FRONT" label="ID card front" icon={IdCard} file={one("NID_FRONT")} busy={busy("NID_FRONT")} onPick={(file) => upload.mutate({ kind: "NID_FRONT", file })} onRemove={setRemoving} />
          <PictureTile kind="NID_BACK" label="ID card back" icon={IdCard} file={one("NID_BACK")} busy={busy("NID_BACK")} onPick={(file) => upload.mutate({ kind: "NID_BACK", file })} onRemove={setRemoving} />
        </div>
      </RecordSection>

      <RecordSection title="Contract and other papers" action={<Button size="sm" variant="outline" onClick={() => setAdding(true)} data-testid="employee-add-paper"><Upload className="h-4 w-4" aria-hidden="true" /> Add a paper</Button>}>
        {papers.length ? (
          <Card className="divide-y divide-line p-0 text-sm" data-testid="employee-papers">
            {papers.map((f) => (
              <div key={f.id} className="flex items-center gap-3 px-4 py-2.5">
                <FileText className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openPrivateFile(f.id).catch((err) => toast.error(getErrorMessage(err, "The file couldn't be opened")))}>
                  <span className="block truncate font-medium text-fg underline-offset-4 hover:underline">{f.label || (f.kind === "CONTRACT" ? say("Contract") : f.originalName)}</span>
                  <span className="block text-xs text-fg-muted"><UiText>{f.kind === "CONTRACT" ? "Contract" : "Other"} · {f.mimeType === "application/pdf" ? "PDF" : "Photo"} · {sizeOf(f.sizeBytes)} · added {formatBookDate(new Date(f.createdAt).toLocaleDateString("en-CA"))}</UiText></span>
                </button>
                <IconButton aria-label={fill(say("Remove {name}"), { name: f.label || f.originalName })} variant="ghost" onClick={() => setRemoving(f)}><Trash2 className="h-4 w-4" aria-hidden="true" /></IconButton>
              </div>
            ))}
          </Card>
        ) : (
          <p className="text-sm text-fg-muted"><UiText>No papers yet. Add the contract, the appointment letter or anything else worth keeping — a photo or a PDF.</UiText></p>
        )}
      </RecordSection>

      <RecordSection
        title="Bonus and deductions"
        description="Each one goes with one month's pay. The monthly salary stays as it is."
        data-testid="employee-adjustments"
        action={
          <span className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setAdjusting("DEDUCTION")} data-testid="employee-deduct">Deduct</Button>
            <Button size="sm" onClick={() => setAdjusting("BONUS")} data-testid="employee-bonus">Give bonus</Button>
          </span>
        }
      >
        {adjustments.length ? (
          <Card className="divide-y divide-line p-0 text-sm">
            {adjustments.map((a) => (
              <div key={a.id} className="px-4 py-2.5" data-testid="adjustment-row">
                <div className="flex items-baseline justify-between gap-3">
                  <p className={a.state === "CANCELLED" ? "min-w-0 font-medium text-fg-muted line-through" : "min-w-0 font-medium text-fg"}><UiText>{a.type === "BONUS" ? "Bonus" : "Deduction"} · {payMonthLabel(a.periodKey)}</UiText></p>
                  <span className={a.state === "CANCELLED" ? "shrink-0 tabular-nums text-fg-muted line-through" : "shrink-0 font-medium tabular-nums text-fg"}>{a.type === "DEDUCTION" ? "−" : "+"}{formatPrice(a.amount)}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <Badge variant={ADJUSTMENT_STATE[a.state].variant}><UiText>{ADJUSTMENT_STATE[a.state].label}</UiText>{a.run ? ` · ${a.run}` : ""}</Badge>
                  {a.note && <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">{a.note}</span>}
                  {(a.state === "WAITING" || a.state === "IN_DRAFT") && <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void askCancel(a)}>Cancel</Button>}
                </div>
              </div>
            ))}
          </Card>
        ) : (
          <p className="text-sm text-fg-muted"><UiText>Nothing yet. A bonus or a one-time deduction you add here goes into that month&apos;s payslip by itself.</UiText></p>
        )}
      </RecordSection>

      <RecordSection
        title="Advance and loan"
        description={owed > 0 ? `Still owed: ${formatPrice(owed)}. Each month's pay takes its part back.` : "Money given ahead of pay, taken back from their pay."}
        data-testid="employee-advances"
        action={<Button size="sm" variant="outline" onClick={() => setAdvancing(true)} data-testid="employee-advance">Give advance</Button>}
      >
        {advances.length ? (
          <Card className="divide-y divide-line p-0 text-sm">
            {advances.map((a) => (
              <div key={a.id} className="px-4 py-2.5" data-testid="advance-row">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 font-medium text-fg"><UiText>{formatPrice(a.amount)} · given {formatBookDate(a.givenOn)}</UiText></p>
                  <Badge variant={ADVANCE_STATE[a.status].variant}><UiText>{ADVANCE_STATE[a.status].label}</UiText></Badge>
                </div>
                <p className="mt-0.5 text-xs text-fg-muted">
                  <UiText>{a.instalment >= a.amount ? fill(say("All from the pay of {month}"), { month: payMonthLabel(a.firstPeriodKey) }) : fill(say("{amount} a month from {month}"), { amount: formatPrice(a.instalment), month: payMonthLabel(a.firstPeriodKey) })}
                  {a.from ? ` · ${fill(say("paid from {name}"), { name: a.from })}` : ""}{a.note ? ` · ${a.note}` : ""}</UiText>
                </p>
                {a.status !== "VOID" && (
                  <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div><dt className="text-fg-muted"><UiText>Taken back</UiText></dt><dd className="tabular-nums text-fg">{formatPrice(a.repaid)}</dd></div>
                    <div><dt className="text-fg-muted"><UiText>On a draft payslip</UiText></dt><dd className="tabular-nums text-fg">{formatPrice(a.inDraft)}</dd></div>
                    <div><dt className="text-fg-muted"><UiText>Still owed</UiText></dt><dd className="font-semibold tabular-nums text-fg">{formatPrice(a.balance)}</dd></div>
                  </dl>
                )}
              </div>
            ))}
          </Card>
        ) : (
          <p className="text-sm text-fg-muted"><UiText>No advance given. When you give one here, the money leaves the account you pick and comes back from their pay by itself.</UiText></p>
        )}
      </RecordSection>

      {advancing && <AdvanceModal employee={{ id: e.id, name: e.name }} onClose={() => setAdvancing(false)} />}
      {adjusting && <AdjustmentModal type={adjusting} employee={{ id: e.id, name: e.name }} onClose={() => setAdjusting(null)} />}
      {editing && <DetailsModal employee={e} onClose={() => setEditing(false)} onDone={() => { setEditing(false); refresh(); }} />}
      {adding && <PaperModal busy={upload.isPending} onClose={() => setAdding(false)} onSave={(kind, file, label) => upload.mutate({ kind, file, label })} />}
      {dialog}
    </RecordPage>
  );
}

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={strong ? "flex items-center justify-between gap-4 px-4 py-2.5 font-semibold" : "flex items-center justify-between gap-4 px-4 py-2.5"}>
      <span className="min-w-0 text-fg"><UiText>{label}</UiText></span>
      <span className="shrink-0 tabular-nums text-fg">{value}</span>
    </div>
  );
}

function Fact({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="text-xs text-fg-muted"><UiText>{label}</UiText></p>
      <p className={value ? "text-fg" : "text-fg-subtle"}><UiText>{value || "Not added"}</UiText></p>
    </div>
  );
}

/** One picture the profile keeps a single copy of: shows it, or asks for it. On a phone the picker offers the camera. */
function PictureTile({ kind, label, icon: Icon, file, busy, onPick, onRemove }: { kind: EmployeeFileKind; label: string; icon: typeof Camera; file: PrivateFile | null; busy: boolean; onPick: (file: File) => void; onRemove: (f: PrivateFile) => void }) {
  const say = useUiWords();
  const input = useRef<HTMLInputElement>(null);
  return (
    <Card className="flex flex-col gap-3 p-3" data-testid={`picture-${kind}`}>
      <button type="button" className="block w-full overflow-hidden rounded-lg" onClick={() => (file ? openPrivateFile(file.id).catch((err) => toast.error(getErrorMessage(err, "The picture couldn't be opened"))) : input.current?.click())} aria-label={file ? fill(say("Open {name}"), { name: say(label) }) : fill(say("Add {name}"), { name: say(label) })}>
        <PrivateImage id={file?.id} alt={label} className="aspect-[4/3] w-full" fallback={<Icon className="h-7 w-7" aria-hidden="true" />} />
      </button>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-fg"><UiText>{label}</UiText></span>
        <span className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="outline" loading={busy} onClick={() => input.current?.click()}>{file ? "Replace" : "Add"}</Button>
          {file && <IconButton aria-label={fill(say("Remove {name}"), { name: say(label) })} variant="ghost" onClick={() => onRemove(file)}><Trash2 className="h-4 w-4" aria-hidden="true" /></IconButton>}
        </span>
      </div>
      <input ref={input} type="file" accept={PICTURES} className="sr-only" tabIndex={-1} aria-hidden="true" data-testid={`picture-input-${kind}`}
        onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) onPick(f); }} />
    </Card>
  );
}

function PaperModal({ busy, onClose, onSave }: { busy: boolean; onClose: () => void; onSave: (kind: EmployeeFileKind, file: File, label: string) => void }) {
  const [kind, setKind] = useState<EmployeeFileKind>("CONTRACT");
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const tooBig = Boolean(file && file.size > MAX_BYTES);
  return (
    <Modal open onClose={onClose} title="Add a paper" description="A photo or a PDF, up to 8 MB. It is kept private." widthClassName="max-w-md"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!file || tooBig} onClick={() => file && onSave(kind, file, label)} data-testid="paper-save">Save</Button></>}>
      <div className="space-y-3">
        <Field htmlFor="pp-kind" label="What is it?">
          <Select id="pp-kind" value={kind} onChange={(e) => setKind(e.target.value as EmployeeFileKind)}>
            <option value="CONTRACT"><UiText>Contract or appointment letter</UiText></option>
            <option value="OTHER"><UiText>Something else</UiText></option>
          </Select>
        </Field>
        <Field htmlFor="pp-label" label="Name" hint="Optional — for example “Contract 2026”.">
          <Input id="pp-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} />
        </Field>
        <Field htmlFor="pp-file" label="File" required error={tooBig ? "The file is larger than 8 MB" : undefined}>
          <Input id="pp-file" type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="paper-file" />
        </Field>
      </div>
    </Modal>
  );
}

/** Who they are and what they are paid. The other lines of pay stay on Payroll › Employees. */
function DetailsModal({ employee: e, onClose, onDone }: { employee: Employee; onClose: () => void; onDone: () => void }) {
  const say = useUiWords();
  const basic = e.payItems.find((i) => i.isBasic);
  const [f, setF] = useState({
    name: e.name, designation: e.designation ?? "", department: e.department ?? "", phone: e.phone ?? "", nidNumber: e.nidNumber ?? "", address: e.address ?? "",
    emergencyContactName: e.emergencyContactName ?? "", emergencyContactPhone: e.emergencyContactPhone ?? "", payoutDetails: e.payoutDetails ?? "",
    joinDate: e.joinDate, leaveDate: e.leaveDate ?? "", notes: e.notes ?? "", basicSalary: basic?.amount !== null && basic?.amount !== undefined ? String(basic.amount) : "",
  });
  const set = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF((x) => ({ ...x, [k]: ev.target.value }));
  const nid = f.nidNumber.replace(/[\s-]/g, "");
  const nidError = nid && !/^(\d{10}|\d{13}|\d{17})$/.test(nid) ? "10, 13 or 17 digits — as printed on the card" : undefined;
  const salaryError = f.basicSalary.trim() && !/^\d+(\.\d{1,2})?$/.test(f.basicSalary.trim()) ? "An amount like 15000" : undefined;
  const datesError = f.leaveDate && f.leaveDate < f.joinDate ? "On or after the joining date" : undefined;
  const valid = f.name.trim().length >= 2 && !nidError && !salaryError && !datesError && Boolean(f.joinDate);
  const save = useMutation({
    mutationFn: () => financeApi.saveEmployee(e.id, {
      name: f.name.trim(), designation: f.designation, department: f.department, phone: f.phone, nidNumber: nid || null, address: f.address,
      emergencyContactName: f.emergencyContactName, emergencyContactPhone: f.emergencyContactPhone, payoutDetails: f.payoutDetails, joinDate: f.joinDate, leaveDate: f.leaveDate || null, notes: f.notes,
      ...(f.basicSalary.trim() && Number(f.basicSalary) !== (basic?.amount ?? null) ? { basicSalary: Number(f.basicSalary) } : {}),
    }),
    onSuccess: () => { toast.success("Saved"); onDone(); },
    onError: (err) => toast.error(getErrorMessage(err, "The details couldn't be saved")),
  });
  return (
    <Modal open onClose={onClose} title={fill(say("Edit {name}"), { name: e.name })} widthClassName="max-w-2xl"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate()} data-testid="employee-save">Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field htmlFor="ed-name" label="Name" required><Input id="ed-name" value={f.name} onChange={set("name")} maxLength={120} /></Field>
        <Field htmlFor="ed-phone" label="Phone"><Input id="ed-phone" inputMode="tel" value={f.phone} onChange={set("phone")} maxLength={30} /></Field>
        <Field htmlFor="ed-nid" label="National ID number" error={nidError}><Input id="ed-nid" inputMode="numeric" className="tabular-nums" value={f.nidNumber} onChange={set("nidNumber")} maxLength={24} autoComplete="off" /></Field>
        <Field htmlFor="ed-salary" label="Basic salary each month" error={salaryError} hint="Used from the next pay run."><Input id="ed-salary" inputMode="decimal" className="tabular-nums" value={f.basicSalary} onChange={set("basicSalary")} /></Field>
        <Field htmlFor="ed-address" label="Address" className="sm:col-span-2"><Input id="ed-address" value={f.address} onChange={set("address")} maxLength={300} /></Field>
        <Field htmlFor="ed-ec-name" label="Emergency contact — name"><Input id="ed-ec-name" value={f.emergencyContactName} onChange={set("emergencyContactName")} maxLength={120} /></Field>
        <Field htmlFor="ed-ec-phone" label="Emergency contact — phone"><Input id="ed-ec-phone" inputMode="tel" value={f.emergencyContactPhone} onChange={set("emergencyContactPhone")} maxLength={30} /></Field>
        <Field htmlFor="ed-des" label="Designation"><Input id="ed-des" value={f.designation} onChange={set("designation")} maxLength={80} /></Field>
        <Field htmlFor="ed-dep" label="Department"><Input id="ed-dep" value={f.department} onChange={set("department")} maxLength={80} /></Field>
        <Field htmlFor="ed-join" label="Joined" required><Input id="ed-join" type="date" value={f.joinDate} onChange={set("joinDate")} /></Field>
        <Field htmlFor="ed-leave" label="Left" hint="Empty while they work here." error={datesError}><Input id="ed-leave" type="date" value={f.leaveDate} onChange={set("leaveDate")} /></Field>
        <Field htmlFor="ed-payout" label="Salary is paid to" hint="Bank account or bKash number." className="sm:col-span-2"><Input id="ed-payout" value={f.payoutDetails} onChange={set("payoutDetails")} maxLength={200} /></Field>
        <Field htmlFor="ed-notes" label="Notes" className="sm:col-span-2"><Textarea id="ed-notes" rows={2} value={f.notes} onChange={set("notes")} maxLength={1000} /></Field>
      </div>
    </Modal>
  );
}
