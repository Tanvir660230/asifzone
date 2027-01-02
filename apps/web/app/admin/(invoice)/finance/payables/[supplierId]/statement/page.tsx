"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { DocumentLine, DocumentPage, DocumentSheet } from "@/components/admin/documents/document";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/api-client";
import * as purchasingApi from "@/lib/api/purchasing";
import { formatBookDate, formatPrice } from "@/lib/format";

/**
 * Printable supplier statement (human-use track step 1): every bill, payment and credit on this supplier's account
 * between two dates, with the balance after each — the paper sent to a supplier to agree what is owed. It reads the
 * same account as the supplier's page, so it always agrees with the books. A sibling of admin/(shell), so it prints as
 * a standalone document; the API enforces ap.read.
 */
export default function SupplierStatementPage() {
  const { supplierId } = useParams<{ supplierId: string }>();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const range = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  const q = useQuery({ queryKey: [...purchasingApi.supplierAccountKey(supplierId), "statement", range], queryFn: () => purchasingApi.getSupplierAccount(supplierId, range), placeholderData: (prev) => prev });
  const a = q.data;
  const closing = a ? (a.statement.length ? a.statement[a.statement.length - 1]!.balance : a.opening) : 0;
  const period = from || to ? `${from ? formatBookDate(from) : "Start"} – ${to ? formatBookDate(to) : "today"}` : a ? `As of ${formatBookDate(a.asOf)}` : null;
  return (
    <DocumentPage kind="statement" noun="statement" loading={q.isLoading} error={q.isError || !a ? getErrorMessage(q.error, "Try again.") : null} onRetry={() => void q.refetch()}>
      {(paper) => a && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 print:hidden" data-testid="statement-range">
            <Field htmlFor="st-from" label="From">
              <Input id="st-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field htmlFor="st-to" label="To">
              <Input id="st-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
          <DocumentSheet kind="statement" paper={paper} title="Supplier statement" number={a.supplier.code} date={period} signatures={["Prepared by", "Agreed by the supplier"]}>
            <dl className="mb-5">
              <dt className="text-xs font-medium text-fg-subtle">Supplier</dt>
              <dd className="font-medium text-fg">{a.supplier.displayName}</dd>
            </dl>
            {/* eslint-disable-next-line no-restricted-syntax -- a printed paper, not a list screen: a plain table prints the same on A4 and on a receipt roll */}
            <table className="w-full border-collapse" data-testid="statement-lines">
              <thead>
                <tr className="border-b border-line text-left text-xs text-fg-subtle">
                  <th scope="col" className="py-1.5 pr-2 font-medium">Date</th>
                  <th scope="col" className="px-2 py-1.5 font-medium">What</th>
                  {paper === "A4" && <th scope="col" className="px-2 py-1.5 text-right font-medium">Bought</th>}
                  {paper === "A4" && <th scope="col" className="px-2 py-1.5 text-right font-medium">Paid</th>}
                  <th scope="col" className="py-1.5 pl-2 text-right font-medium">{paper === "A4" ? "Balance" : "Amount"}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-line-subtle">
                  <td className="py-1.5 pr-2 text-fg-muted" colSpan={paper === "A4" ? 4 : 2}>Owed at the start</td>
                  <td className="py-1.5 pl-2 text-right tabular-nums text-fg">{formatPrice(a.opening)}</td>
                </tr>
                {a.statement.map((l) => (
                  <tr key={l.id} className="border-b border-line-subtle align-top">
                    <td className="whitespace-nowrap py-1.5 pr-2 tabular-nums text-fg">{formatBookDate(l.date)}</td>
                    <td className="px-2 py-1.5 text-fg">{l.description}{l.reference ? <span className="block text-xs text-fg-muted">{l.reference}</span> : null}</td>
                    {paper === "A4" && <td className="px-2 py-1.5 text-right tabular-nums text-fg">{l.owedMore ? formatPrice(l.owedMore) : ""}</td>}
                    {paper === "A4" && <td className="px-2 py-1.5 text-right tabular-nums text-fg">{l.owedLess ? formatPrice(l.owedLess) : ""}</td>}
                    <td className="py-1.5 pl-2 text-right tabular-nums text-fg">{paper === "A4" ? formatPrice(l.balance) : `${l.owedLess ? "−" : ""}${formatPrice(l.owedMore || l.owedLess)}`}</td>
                  </tr>
                ))}
                {!a.statement.length && (
                  <tr><td colSpan={paper === "A4" ? 5 : 3} className="py-3 text-fg-muted">Nothing bought or paid in this period.</td></tr>
                )}
              </tbody>
            </table>
            <div className="ml-auto mt-4 max-w-xs">
              <DocumentLine label={closing < 0 ? "The supplier owes the store" : "Still to pay"} value={formatPrice(Math.abs(closing))} strong />
            </div>
          </DocumentSheet>
        </>
      )}
    </DocumentPage>
  );
}
