"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/admin/empty-state";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { ListPage } from "@/components/admin/patterns/list-page";
import { ReasonModal } from "@/components/admin/purchasing/reason-modal";
import { INVOICE_LINE_LABEL, INVOICE_STATUS_BADGE, INVOICE_STATUS_LABEL } from "@/components/admin/purchasing/status";
import { SupplierInvoiceModal } from "@/components/admin/payables/invoice-modal";
import { useCapabilities } from "@/hooks/use-capability";
import { useCreateParam } from "@/hooks/use-create-param";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import * as purchasingApi from "@/lib/api/purchasing";
import type { SupplierInvoice, SupplierInvoiceKind } from "@/lib/api/purchasing";
import { formatBookDate, formatPrice } from "@/lib/format";
import { PermissionState } from "@/components/admin/permission-state";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const errorCode = (err: unknown) => (err instanceof ApiError ? (err.details as { code?: string } | undefined)?.code : undefined);

/** Supplier bills and credit notes (docs/FINANCE_PHASE_4E.md): what you owe each supplier. Posting a bill moves goods
 * received from "not yet invoiced" into payables; a price different from the order adjusts the goods' cost. */
export default function SupplierInvoicesPage() {
  const say = useUiWords();
  const { can, ready } = useCapabilities();
  const queryClient = useQueryClient();
  const allowed = can("ap.view");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState<SupplierInvoiceKind | null>(null);
  useCreateParam("bill", () => setCreating("INVOICE"));
  const [voiding, setVoiding] = useState<SupplierInvoice | null>(null);
  const [variance, setVariance] = useState<{ invoice: SupplierInvoice; message: string } | null>(null);
  const query = { status: status || undefined, kind: kind || undefined, q: q.trim() || undefined, pageSize: 100 };
  const list = useQuery({ queryKey: purchasingApi.payablesKeys.invoices(query), queryFn: () => purchasingApi.listSupplierInvoices(query), enabled: allowed });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: purchasingApi.purchasingKeys.all });

  const post = useMutation({
    mutationFn: ({ invoice, reason }: { invoice: SupplierInvoice; reason?: string }) => purchasingApi.postSupplierInvoice(invoice.id, reason),
    onSuccess: (r) => { refresh(); setVariance(null); toast.success(fill(say("{number} posted"), { number: r.invoice.number })); },
    onError: (err, v) => {
      if (errorCode(err) === "INVOICE_PRICE_VARIANCE" && can("purchasing.approve") && !v.reason) setVariance({ invoice: v.invoice, message: getErrorMessage(err, "") });
      else toast.error(getErrorMessage(err, "The document couldn't be posted"));
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => purchasingApi.deleteSupplierInvoice(id),
    onSuccess: () => { refresh(); toast.success("Draft deleted"); },
    onError: (err) => toast.error(getErrorMessage(err, "The draft couldn't be deleted")),
  });
  const voidIt = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => purchasingApi.voidSupplierInvoice(id, reason),
    onSuccess: (i) => { refresh(); setVoiding(null); toast.success(fill(say("{number} voided"), { number: i.number })); },
    onError: (err) => toast.error(getErrorMessage(err, "The document couldn't be voided")),
  });

  if (ready && !allowed) {
    return (
      <div>
        <ModuleTabs />
        <PermissionState icon={FileText} page="Payables" />
      </div>
    );
  }
  const filtered = Boolean(status || kind || q.trim());
  return (
    <ListPage
      title="Supplier bills"
      description="Bills and credit notes from suppliers, matched to what you received, returned or ordered."
      action={can("ap.manage") && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setCreating("CREDIT_NOTE")} data-testid="new-credit-note">Credit note</Button>
          <Button size="sm" onClick={() => setCreating("INVOICE")} data-testid="new-bill"><Plus className="h-4 w-4" /> New bill</Button>
        </div>
      )}
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={q} onChange={setQ} placeholder="Number, reference or supplier" wrapperClassName="w-full sm:w-72" />
        <Select aria-label={say("Kind")} value={kind} onChange={(e) => setKind(e.target.value)} className="w-full sm:w-40">
          <option value=""><UiText>Bills and credits</UiText></option>
          <option value="INVOICE"><UiText>Bills</UiText></option>
          <option value="CREDIT_NOTE"><UiText>Credit notes</UiText></option>
        </Select>
        <Select aria-label={say("Status")} value={status} onChange={(e) => setStatus(e.target.value)} className="w-full sm:w-40">
          <option value=""><UiText>Every status</UiText></option>
          <option value="DRAFT"><UiText>Draft</UiText></option>
          <option value="POSTED"><UiText>Posted</UiText></option>
          <option value="VOID"><UiText>Void</UiText></option>
        </Select>
      </div>
      {list.isLoading && <Skeleton className="h-40 w-full" />}
      {list.isError && <Alert variant="danger" loadFailed title="Supplier bills couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => list.refetch()}>Retry</Button>}>{getErrorMessage(list.error, "")}</Alert>}
      {list.data?.invoices.length === 0 && <EmptyState icon={FileText} title={filtered ? "Nothing matches" : "No supplier bills yet"} description={filtered ? "Try other filters." : "Enter a bill when a supplier invoices goods you received or a service you ordered."} />}
      {/* A list, so a table: one bill per row with its lines under the number. The card per bill showed three on a screen. */}
      {list.data && list.data.invoices.length > 0 && (
        <TableContainer>
          <Table className="min-w-[860px]">
            <TableHead>
              <tr>
                <TableHeaderCell>Bill</TableHeaderCell>
                <TableHeaderCell>Supplier</TableHeaderCell>
                <TableHeaderCell>Date</TableHeaderCell>
                <TableHeaderCell>Due</TableHeaderCell>
                <TableHeaderCell align="right">Amount</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell align="right"><span className="sr-only"><UiText>Actions</UiText></span></TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {list.data.invoices.map((i) => (
                <TableRow key={i.id} className="align-top" data-testid="invoice-card">
                  <TableCell data-cell="title"><div className="min-w-0 font-normal">
                    <p className="font-medium text-fg">
                      {i.number} <span className="font-normal text-fg-muted">· {say(i.kind === "INVOICE" ? "bill" : "credit note")} {i.supplierRef}</span>
                    </p>
                    <ul className="mt-0.5 space-y-0.5 text-xs text-fg-muted">
                      {i.lines.map((l) => (
                        <li key={l.id}>
                          <UiText>{INVOICE_LINE_LABEL[l.lineType]}</UiText>: <span className="text-fg">{l.description}</span>
                          {l.goodsReceipt && !l.description.includes(l.goodsReceipt.number) && <> · {l.goodsReceipt.number}</>}
                          {l.purchaseReturn && !l.description.includes(l.purchaseReturn.number) && <> · {l.purchaseReturn.number}</>}
                          {l.productionOrder && <> · <Link href={`/admin/manufacturing/production-orders/${l.productionOrder.id}`} className="underline-offset-4 hover:underline"><UiText>open order</UiText></Link></>}
                          <span className="tabular-nums"> · <UiText>{l.quantity} × {formatPrice(l.unitPrice)}{l.tax ? ` + tax ${formatPrice(l.tax)}` : ""}</UiText></span>
                          {l.priceDifference ? <span className={l.priceDifference > 0 ? "text-warning-fg" : undefined}> · <UiText>price difference {formatPrice(l.priceDifference)}</UiText></span> : null}
                        </li>
                      ))}
                    </ul>
                    {(i.varianceReason || i.voidReason) && <p className="mt-0.5 text-xs text-fg-muted">{[i.varianceReason && `${say("Price variance approved")}: ${i.varianceReason}`, i.voidReason && `${say("Voided")}: ${i.voidReason}`].filter(Boolean).join(" · ")}</p>}
                  </div></TableCell>
                  <TableCell data-label="Supplier">{i.supplier.displayName}</TableCell>
                  <TableCell data-label="Date" className="whitespace-nowrap text-fg-muted">{formatBookDate(i.invoiceDate)}</TableCell>
                  <TableCell data-label="Due" className="whitespace-nowrap">
                    {i.kind === "INVOICE" && i.dueDate ? <span className={i.overdue ? "text-danger-fg" : "text-fg-muted"}><UiText>{formatBookDate(i.dueDate)}{i.overdue ? " (overdue)" : ""}</UiText></span> : <span className="text-fg-subtle">—</span>}
                  </TableCell>
                  <TableCell data-label="Amount" align="right" className="whitespace-nowrap font-medium">
                    {i.kind === "CREDIT_NOTE" ? "−" : ""}{formatPrice(i.total)}
                    {i.status === "POSTED" && i.outstanding !== null && i.settled > 0 && (
                      <span className="block text-xs font-normal text-fg-muted"><UiText>{i.outstanding === 0 ? (i.kind === "INVOICE" ? "paid in full" : "fully used") : `${formatPrice(i.outstanding)} ${i.kind === "INVOICE" ? "still owed" : "left"}`}</UiText></span>
                    )}
                  </TableCell>
                  <TableCell data-cell="badge"><Badge variant={INVOICE_STATUS_BADGE[i.status]} className="capitalize">{say(INVOICE_STATUS_LABEL[i.status])}</Badge></TableCell>
                  <TableCell data-cell="action" align="right">
                    {can("ap.manage") && i.status !== "VOID" && (
                      <div className="flex justify-end gap-2">
                        {i.status === "DRAFT" && <Button size="sm" loading={post.isPending} onClick={() => post.mutate({ invoice: i })} data-testid="invoice-card-post">Post</Button>}
                        {i.status === "DRAFT" && <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate(i.id)}>Delete draft</Button>}
                        {i.status === "POSTED" && <Button size="sm" variant="outline" onClick={() => setVoiding(i)}>Void</Button>}
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </tbody>
          </Table>
        </TableContainer>
      )}
      {creating && (
        <SupplierInvoiceModal
          kind={creating}
          onClose={() => setCreating(null)}
          onDone={(invoice, posted) => { refresh(); setCreating(null); toast.success(fill(posted ? say("{number} posted") : say("{number} saved as a draft"), { number: invoice.number })); }}
        />
      )}
      {voiding && <ReasonModal title={fill(say("Void {number}"), { number: voiding.number })} hint="Its journal is reversed; a price difference it put on the goods comes off again. The goods or costs it billed can then be billed again." loading={voidIt.isPending} onClose={() => setVoiding(null)} onConfirm={(reason) => voidIt.mutate({ id: voiding.id, reason })} />}
      {variance && <ReasonModal title={fill(say("Approve the price on {number}"), { number: variance.invoice.number })} hint={variance.message} loading={post.isPending} onClose={() => setVariance(null)} onConfirm={(reason) => post.mutate({ invoice: variance.invoice, reason })} />}
    </ListPage>
  );
}
