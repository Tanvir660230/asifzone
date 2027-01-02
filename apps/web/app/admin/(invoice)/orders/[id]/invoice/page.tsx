"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { DocumentPage, usePaper } from "@/components/admin/documents/document";
import { InvoiceReceipt } from "@/components/admin/documents/invoice-receipt";
import { InvoiceDocument } from "@/components/orders/invoice-document";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { getErrorMessage } from "@/lib/api-client";

/** An order's invoice: the full sheet the customer also sees in their account, or a receipt-printer roll. */
export default function OrderInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({ queryKey: ["admin-order", id], queryFn: () => adminOrdersApi.getOrder(id) });
  const { store } = usePaper("invoice");
  const order = q.data?.order;
  return (
    <DocumentPage kind="invoice" noun="invoice" ownMargins loading={q.isLoading} error={q.isError || !order ? getErrorMessage(q.error, "Try again.") : null} onRetry={() => void q.refetch()}>
      {(paper) => order && (paper === "A4" ? <InvoiceDocument order={order} store={store} /> : <InvoiceReceipt order={order} paper={paper} />)}
    </DocumentPage>
  );
}
