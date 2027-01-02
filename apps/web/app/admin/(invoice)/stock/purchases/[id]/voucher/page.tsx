"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { DocumentLine, DocumentPage, DocumentSheet } from "@/components/admin/documents/document";
import { getErrorMessage } from "@/lib/api-client";
import * as stockApi from "@/lib/api/stock";
import { formatBookDate, formatPrice } from "@/lib/format";

const money = (v: number | null | undefined) => (v === null || v === undefined ? "—" : formatPrice(v));

/**
 * Printable purchase voucher (human-use track step 1): what was bought from whom, what it cost, what is paid and what
 * is still owed — the paper kept with the supplier's own bill. A sibling of admin/(shell) like the order invoice, so it
 * prints as a standalone document. Its number is the goods receipt's; a purchase recorded before stock costing started
 * has no number and prints none. The API enforces purchasing.read; amounts print only for roles that may see costs.
 */
export default function PurchaseVoucherPage() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({ queryKey: stockApi.stockKeys.purchase(id), queryFn: () => stockApi.getStockPurchase(id) });
  const p = q.data?.purchase;
  return (
    <DocumentPage kind="voucher" noun="voucher" loading={q.isLoading} error={q.isError || !p ? getErrorMessage(q.error, "Try again.") : null} onRetry={() => void q.refetch()}>
      {(paper) => p && (
        <DocumentSheet
          kind="voucher"
          paper={paper}
          title="Purchase voucher"
          number={p.receipt?.number}
          date={formatBookDate(p.date)}
          note={!p.complete ? "Not finished" : p.moneyPending ? "Not in the books yet" : undefined}
          signatures={["Received by", "Approved by"]}
        >
          <dl className="mb-5 grid grid-cols-2 gap-4">
            <div>
              <dt className="text-xs font-medium text-fg-subtle">Bought from</dt>
              <dd className="font-medium text-fg">{p.supplier.name}</dd>
            </div>
            {(p.reference || p.invoice?.number) && (
              <div>
                <dt className="text-xs font-medium text-fg-subtle">Bill</dt>
                <dd className="text-fg">{[p.reference, p.invoice?.number].filter(Boolean).join(" · ")}</dd>
              </div>
            )}
          </dl>

          {/* eslint-disable-next-line no-restricted-syntax -- a printed paper, not a list screen: a plain table prints the same on A4 and on a receipt roll */}
          <table className="w-full border-collapse" data-testid="voucher-items">
            <thead>
              <tr className="border-b border-line text-left text-xs text-fg-subtle">
                <th scope="col" className="py-1.5 pr-2 font-medium">Item</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">Qty</th>
                {paper === "A4" && <th scope="col" className="px-2 py-1.5 text-right font-medium">Each</th>}
                <th scope="col" className="py-1.5 pl-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {p.lines.map((l) => (
                <tr key={l.variantId} className="border-b border-line-subtle align-top">
                  <td className="py-1.5 pr-2 text-fg">{l.name}{l.damaged ? <span className="block text-xs text-fg-muted">{l.damaged} arrived damaged</span> : null}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-fg">{l.quantity.toLocaleString("en-US")} {l.unit}</td>
                  {paper === "A4" && <td className="px-2 py-1.5 text-right tabular-nums text-fg">{l.amount !== null && l.quantity ? formatPrice(l.amount / l.quantity) : "—"}</td>}
                  <td className="py-1.5 pl-2 text-right tabular-nums text-fg">{money(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ml-auto mt-4 max-w-xs">
            <DocumentLine label="Goods" value={money(p.goods)} />
            {p.extrasLines.map((e, i) => <DocumentLine key={i} label={e.description} value={money(e.amount)} />)}
            <DocumentLine label="Purchase total" value={money(p.total)} strong />
            {p.bill && (
              <>
                {(p.paidNow ?? 0) + (p.extras ?? 0) > 0 && <DocumentLine label={`Paid on the day${p.paidFrom ? ` · ${p.paidFrom.kind === "OWNER" ? "owner" : p.paidFrom.name}` : ""}`} value={money((p.paidNow ?? 0) + (p.extras ?? 0))} />}
                {(p.fromAdvance ?? 0) > 0 && <DocumentLine label="From advance" value={money(p.fromAdvance)} />}
                {p.bill.paid - (p.paidNow ?? 0) - (p.fromAdvance ?? 0) > 0.004 && <DocumentLine label="Paid later" value={money(p.bill.paid - (p.paidNow ?? 0) - (p.fromAdvance ?? 0))} />}
                <DocumentLine label="Still to pay" value={money(p.bill.stillToPay)} strong />
              </>
            )}
          </div>
          {p.note && <p className="mt-5 whitespace-pre-wrap text-fg-muted">{p.note}</p>}
        </DocumentSheet>
      )}
    </DocumentPage>
  );
}
