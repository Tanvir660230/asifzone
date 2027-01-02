"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { DocumentLine, DocumentPage, DocumentSheet } from "@/components/admin/documents/document";
import { Checkbox } from "@/components/ui/checkbox";
import { paymentReceipt } from "@/lib/admin/payment-receipt";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { getErrorMessage } from "@/lib/api-client";
import { formatPrice, formatStoreDate } from "@/lib/format";

/** A receipt for one payment on an order, to hand to the customer or send as a PDF (docs/PAPERS.md). */
export default function PaymentReceiptPage() {
  const { id, paymentId } = useParams<{ id: string; paymentId: string }>();
  const q = useQuery({ queryKey: ["admin-order", id], queryFn: () => adminOrdersApi.getOrder(id) });
  // Staff wrote the note for each other: it prints only when they say so.
  const [withNote, setWithNote] = useState(false);
  const order = q.data?.order;
  const receipt = order && paymentReceipt(order, paymentId);
  const problem =
    q.isError || !order ? getErrorMessage(q.error, "Try again.")
    : receipt?.state === "cancelled" ? "This payment was cancelled, so it has no receipt."
    : receipt?.state === "gone" ? "This payment isn't on the order."
    : null;
  return (
    <DocumentPage kind="receipt" noun="receipt" loading={q.isLoading} error={problem} onRetry={q.isError ? () => void q.refetch() : undefined}>
      {(paper) => order && receipt?.state === "ok" && (
        <>
          {receipt.note && (
            <label className="mb-4 flex min-h-11 items-center gap-2 text-sm text-fg print:hidden">
              <Checkbox checked={withNote} onChange={(e) => setWithNote(e.target.checked)} data-testid="receipt-with-note" />
              <span className="min-w-0 break-words">Print the note: “{receipt.note}”</span>
            </label>
          )}
          <DocumentSheet kind="receipt" paper={paper} title="Payment receipt" number={order.orderNumber} date={formatStoreDate(receipt.settledAt)} signatures={["Received by"]}>
            <p className="text-xs font-medium text-fg-subtle">Received from</p>
            <p className="font-medium text-fg">{order.customerName}</p>
            <p className="tabular-nums text-fg-muted">{order.customerPhone}</p>

            <div className={paper === "A4" ? "mt-5 max-w-sm" : "mt-3"}>
              <DocumentLine label="Amount received" value={<span data-testid="receipt-amount">{formatPrice(receipt.amount)}</span>} strong />
              {receipt.how && <DocumentLine label="Paid by" value={receipt.how} />}
              {receipt.returnCharge && <DocumentLine label="For" value="Return delivery" />}
              {withNote && <p className="whitespace-pre-wrap break-words py-0.5 text-fg-muted" data-testid="receipt-note">{receipt.note}</p>}
            </div>

            {receipt.balance && (
              <div className={paper === "A4" ? "mt-5 max-w-sm" : "mt-3"} data-testid="receipt-balance">
                <p className="pb-1 text-xs font-medium text-fg-subtle">The order on {formatStoreDate(new Date())}</p>
                <DocumentLine label="Order total" value={formatPrice(receipt.balance.total)} />
                <DocumentLine label="Received in all" value={formatPrice(receipt.balance.received)} />
                {receipt.balance.givenBack > 0 && <DocumentLine label="Given back" value={`−${formatPrice(receipt.balance.givenBack)}`} />}
                <DocumentLine label="Still to pay" value={formatPrice(receipt.balance.due)} strong />
              </div>
            )}
          </DocumentSheet>
        </>
      )}
    </DocumentPage>
  );
}
