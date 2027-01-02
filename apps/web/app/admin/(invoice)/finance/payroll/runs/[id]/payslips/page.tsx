"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { DocumentLine, DocumentPage, DocumentSheet, type Paper } from "@/components/admin/documents/document";
import { Alert } from "@/components/ui/alert";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import type { PayRun, Payslip } from "@/lib/api/finance";
import { formatPrice, formatBookDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const monthLabel = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** Printable payslips of a pay run (docs/FINANCE_PAYROLL.md) — all of them, or one with ?slip=<id>. A sibling of
 * admin/(shell) like the order invoice, so it prints as a standalone document. The API enforces finance.sensitive. */
export default function PayslipsPrintPage() {
  const { id } = useParams<{ id: string }>();
  const slipId = useSearchParams().get("slip");
  const run = useQuery({ queryKey: financeApi.payrollKeys.run(id), queryFn: () => financeApi.getPayRun(id) });
  const r = run.data;
  const slips = r ? (slipId ? r.payslips.filter((p) => p.id === slipId) : r.payslips) : [];
  return (
    <DocumentPage
      kind="payslip"
      noun={slips.length === 1 ? "payslip" : `${slips.length} payslips`}
      printDisabled={!slips.length}
      loading={run.isLoading}
      error={run.isError || !r ? getErrorMessage(run.error, "Try again.") : null}
      onRetry={() => void run.refetch()}
    >
      {(paper) => r && (slips.length
        ? <div className="space-y-8 print:space-y-0 max-sm:space-y-4">{slips.map((p) => <PayslipDocument key={p.id} run={r} slip={p} paper={paper} />)}</div>
        : <Alert variant="neutral" title="No payslips to print">This pay run has no payslips{slipId ? " with that id" : ""}.</Alert>)}
    </DocumentPage>
  );
}

function PayslipDocument({ run, slip, paper }: { run: PayRun; slip: Payslip; paper: Paper }) {
  const narrow = paper !== "A4";
  const earnings = slip.lines.filter((l) => l.kind === "EARNING");
  const deductions = slip.lines.filter((l) => l.kind === "DEDUCTION");
  const employer = slip.lines.filter((l) => l.kind === "EMPLOYER_CONTRIBUTION");
  const paid = slip.payment.status === "PAID" ? `Paid ${slip.payment.movement ? formatBookDate(slip.payment.movement.date) : ""}${slip.payment.movement?.from ? ` from ${slip.payment.movement.from}` : ""}` : slip.payment.status === "AWAITING_APPROVAL" ? "Payment awaiting approval" : "Not paid yet";
  return (
    <div className="print:break-after-page print:last:break-after-auto" data-testid="payslip-document">
      <DocumentSheet
        kind="payslip"
        paper={paper}
        title={`Payslip · ${monthLabel(run.periodKey)}`}
        number={run.number}
        date={`Pay date ${formatBookDate(run.payDate)}`}
        note={run.status === "POSTED" ? null : run.status === "DRAFT" ? "Draft — not final" : "Reversed"}
        signatures={["Paid by", "Received by"]}
      >
        <dl className={cn("grid gap-4", narrow ? "mb-3" : "mb-6 grid-cols-2")}>
          <div>
            <dt className="text-xs font-medium text-fg-subtle">Employee</dt>
            <dd className="font-medium text-fg">{slip.employee.name}</dd>
            <dd className="text-fg-muted">{slip.employee.number}{slip.employee.designation ? ` · ${slip.employee.designation}` : ""}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-fg-subtle">Days paid</dt>
            <dd className="text-fg">{slip.daysPayable} of {slip.daysInPeriod}</dd>
            {slip.employee.payoutDetails && <dd className="break-words text-fg-muted">Paid to {slip.employee.payoutDetails}</dd>}
          </div>
        </dl>

        <div className={cn("grid gap-4", !narrow && "sm:grid-cols-2 sm:gap-6 print:grid-cols-2")}>
          <Section title="Earnings" lines={earnings} total={slip.gross} totalLabel="Gross pay" />
          <Section title="Deductions" lines={deductions} total={slip.deductions} totalLabel="Total deductions" />
        </div>

        <div className={cn("flex items-center justify-between border-y border-line", narrow ? "mt-3 py-2" : "mt-6 py-3")}>
          <span className="font-semibold text-fg">Net pay</span>
          <span className={cn("font-semibold tabular-nums text-fg", narrow ? "text-sm" : "text-lg")} data-testid="payslip-net">{formatPrice(slip.net)}</span>
        </div>
        <p className="mt-2 text-fg-muted">{paid}</p>

        {employer.length > 0 && (
          <div className={cn("text-xs", narrow ? "mt-3" : "mt-6")}>
            <p className="mb-1 font-medium text-fg-muted">Paid by the employer on top of your pay</p>
            {employer.map((l) => <DocumentLine key={l.componentId} label={l.name} value={formatPrice(l.amount)} />)}
          </div>
        )}
      </DocumentSheet>
    </div>
  );
}

function Section({ title, lines, total, totalLabel }: { title: string; lines: Payslip["lines"]; total: number; totalLabel: string }) {
  return (
    <section>
      <h2 className="mb-2 text-xs font-medium text-fg-subtle">{title}</h2>
      {lines.length ? lines.map((l) => <DocumentLine key={l.componentId} label={l.name} value={formatPrice(l.amount)} />) : <p className="text-fg-muted">None</p>}
      <p className="mt-1 flex justify-between gap-2 border-t border-line-subtle pt-1 font-medium"><span>{totalLabel}</span><span className="tabular-nums">{formatPrice(total)}</span></p>
    </section>
  );
}
