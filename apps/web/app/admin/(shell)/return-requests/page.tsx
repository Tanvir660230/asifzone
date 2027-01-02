"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, RotateCcw, X } from "lucide-react";
import { type ReturnCompensation, type ReturnRequest, type ReturnRequestStatus } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { SegmentedControl } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableContainer, TableHead, TableHeaderCell, TableSkeleton } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { ExchangeReview } from "@/components/admin/orders/exchange-review";
import { invalidateOrderQueries, useOrderPermissions } from "@/components/admin/orders/order-domain";
import * as returnRequestsApi from "@/lib/api/admin-return-requests";
import { useUrlState } from "@/hooks/use-url-state";
import { urlParam } from "@/lib/url-state";
import { approvalStatusBadgeVariant, formatPrice, formatStoreDate, orderStatusLabel } from "@/lib/format";
import { CallLink } from "@/components/admin/softphone/call-link";
import { ApiError } from "@/lib/api-client";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const PAGE_SIZE = 20;
type StatusFilter = ReturnRequestStatus | "ALL";
const STATUS_VALUES = ["PENDING", "APPROVED", "REJECTED", "ALL"] as const;
const URL_SCHEMA = {
  "f.status": urlParam.enum(STATUS_VALUES, "PENDING"),
  page: urlParam.page(),
  tab: urlParam.string(""),
};
const URL_ALIASES = { "f.status": "status" } as const;
const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: "PENDING", label: "To review" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "ALL", label: "All" },
];

const REVIEW_TITLE = {
  APPROVED: { exchange: "Approve exchange", return: "Approve return" },
  REJECTED: { exchange: "Reject exchange", return: "Reject return" },
} as const;

interface Review {
  request: ReturnRequest;
  decision: "APPROVED" | "REJECTED";
}

/** What approving does — performed by the server in one transaction (return-request.service reviewReturnRequest): a
 * return moves the order to RETURNED through the order state machine (the return is recorded; refund-due alert when paid);
 * an exchange records the original item as returned, takes the requested variant and creates a replacement order priced
 * by the D6 rule. Returned units go back into stock only when the parcel is received on the order (owner decision M2). */
function approvalEffects(r: ReturnRequest): string[] {
  if (r.type === "EXCHANGE") return [];
  return [
    "The order moves to Returned. Its units go back into stock when you receive the parcel on the order — check for damage then.",
    "Loyalty points earned on the order are reversed.",
    "If the customer paid, a refund becomes due (record it on the order once sent).",
  ];
}

export default function AdminReturnRequestsPage() {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const perms = useOrderPermissions();
  const [url, setUrl] = useUrlState(URL_SCHEMA, { aliases: URL_ALIASES });
  const status = url["f.status"];
  const page = url.page;
  const [review, setReview] = useState<Review | null>(null);
  const [note, setNote] = useState("");
  /** Exchange downgrade / approved return: where the money owed back goes (server default when not chosen). */
  const [compensation, setCompensation] = useState<ReturnCompensation | undefined>(undefined);
  const [exchangeReady, setExchangeReady] = useState(false);

  // Parcels on their way back are Orders › Coming back (Order Operations); the old ?tab=parcels link opens it.
  const router = useRouter();
  useEffect(() => {
    if (url.tab === "parcels") router.replace("/admin/orders?queue=comingBack");
  }, [router, url.tab]);

  const { data, isLoading } = useQuery({
    queryKey: ["admin-return-requests", { status, page }],
    queryFn: () => returnRequestsApi.listReturnRequests({ page, pageSize: PAGE_SIZE, status: status === "ALL" ? undefined : status }),
    placeholderData: (prev) => prev,
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, decision, adminNote }: { id: string; decision: "APPROVED" | "REJECTED"; adminNote: string | null }) =>
      returnRequestsApi.reviewReturnRequest(id, {
        status: decision,
        adminNote,
        ...(decision === "APPROVED" && compensation ? { compensation } : {}),
      }),
    onSuccess: (_, { decision }) => {
      queryClient.invalidateQueries({ queryKey: ["admin-return-requests"] });
      invalidateOrderQueries(queryClient, review?.request.orderId);
      setReview(null);
      toast.success(decision === "APPROVED" ? "Request approved" : "Request rejected");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to update the request"),
  });

  function openReview(request: ReturnRequest, decision: Review["decision"]) {
    setNote("");
    setCompensation(undefined);
    setExchangeReady(false);
    setReview({ request, decision });
  }

  const items = data?.items ?? [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const canReview = (r: ReturnRequest) => perms.returns && r.status === "PENDING" && Boolean(r.order);

  const actions = (r: ReturnRequest) =>
    canReview(r) ? (
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => openReview(r, "REJECTED")}>
          <X size={14} /> Reject
        </Button>
        <Button size="sm" onClick={() => openReview(r, "APPROVED")}>
          <Check size={14} /> Approve
        </Button>
      </div>
    ) : null;

  const orderLink = (r: ReturnRequest) =>
    r.order ? (
      <span className="flex flex-col">
        <Link href={`/admin/orders/${r.order.id}`} className="font-medium text-fg hover:text-info-fg hover:underline">
          {r.order.orderNumber}
        </Link>
        {r.order.customerPhone && (
          <CallLink phone={r.order.customerPhone} name={r.order.customerName} orderId={r.order.id} className="text-xs tabular-nums text-fg-muted underline-offset-2 hover:text-fg hover:underline">
            {r.order.customerPhone}
          </CallLink>
        )}
      </span>
    ) : (
      <span className="text-fg-subtle">—</span>
    );

  const typeCell = (r: ReturnRequest) => (
    <>
      <UiText>{r.type === "EXCHANGE" ? "Exchange" : "Return"}</UiText>
      {r.type === "EXCHANGE" && r.originalSizeSnapshot && (
        <span className="block text-xs text-fg-subtle">
          {r.originalSizeSnapshot}/{r.originalColorSnapshot} → {r.requestedSizeSnapshot}/{r.requestedColorSnapshot}
        </span>
      )}
      {r.exchangeOrder && (
        <Link href={`/admin/orders/${r.exchangeOrder.id}`} className="block text-xs text-info-fg hover:underline">
          <UiText>Replacement</UiText> {r.exchangeOrder.orderNumber}
        </Link>
      )}
    </>
  );

  const empty = (
    <EmptyState
      icon={RotateCcw}
      title={status === "PENDING" ? "Nothing to review" : "No requests here"}
      description={status === "PENDING" ? "New return and exchange requests from customers appear here." : "Try another filter."}
    />
  );

  return (
    <ListPage title="Return requests" description="Review customer returns and exchanges. Approving runs the return or exchange on the order."
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          aria-label={t("Filter by review status")}
          value={status}
          onChange={(v) => setUrl({ "f.status": v, page: 1 })}
          options={STATUS_FILTERS}
        />
        {data && <span className="text-xs tabular-nums text-fg-subtle"><UiText>{data.total} {data.total === 1 ? "request" : "requests"}</UiText></span>}
      </div>

      <TableContainer className="hidden lg:block">
        <Table>
            <TableHead>
              <tr>
                <TableHeaderCell>Order</TableHeaderCell>
                <TableHeaderCell>Customer</TableHeaderCell>
                <TableHeaderCell>Type</TableHeaderCell>
                <TableHeaderCell>Reason</TableHeaderCell>
                <TableHeaderCell>Requested</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell align="right">
                  <span className="sr-only"><UiText>Actions</UiText></span>
                </TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {isLoading && <TableSkeleton rows={5} cols={7} />}
              {data && items.length === 0 && (
                <tr>
                  <td colSpan={7}>{empty}</td>
                </tr>
              )}
              {items.map((r) => (
                <tr key={r.id} className="ui-table-row">
                  <td className="px-4 py-3">
                    {orderLink(r)}
                    {r.order && (
                      <span className="block text-xs text-fg-subtle">
                        {formatPrice(r.order.total)} · <UiText>{orderStatusLabel(r.order.status)}</UiText>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-fg-muted">
                    {r.customer?.name}
                    <span className="block text-xs text-fg-subtle">{r.customer?.email}</span>
                  </td>
                  <td className="px-4 py-3 text-fg-muted">{typeCell(r)}</td>
                  <td className="max-w-xs px-4 py-3 text-fg-muted">
                    {r.reason}
                    {r.note && <span className="block text-xs text-fg-subtle">{r.note}</span>}
                    {r.adminNote && <span className="block text-xs text-fg-muted"><UiText>Staff</UiText>: {r.adminNote}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-fg-muted">{formatStoreDate(r.createdAt)}</td>
                  <td className="px-4 py-3">
                    <Badge variant={approvalStatusBadgeVariant(r.status)} dot>
                      <UiText>{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</UiText>
                    </Badge>
                  </td>
                  <td className="px-4 py-3">{actions(r)}</td>
                </tr>
              ))}
            </tbody>
        </Table>
      </TableContainer>

      <div className="space-y-3 lg:hidden">
        {isLoading && Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-36 rounded-xl ui-skeleton" aria-hidden="true" />)}
        {data && items.length === 0 && <div className="ui-card">{empty}</div>}
        {items.map((r) => (
          <article key={r.id} className="ui-card space-y-2 p-3.5 text-sm" aria-label={`${t("Return request")} ${r.order?.orderNumber ?? ""}`}>
            <div className="flex items-center justify-between gap-2">
              {orderLink(r)}
              <Badge variant={approvalStatusBadgeVariant(r.status)} dot>
                <UiText>{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</UiText>
              </Badge>
            </div>
            <p className="text-fg-muted">{typeCell(r)}</p>
            <p className="text-fg">{r.reason}</p>
            {r.note && <p className="text-xs text-fg-muted">{r.note}</p>}
            {r.adminNote && <p className="text-xs text-fg-muted"><UiText>Staff</UiText>: {r.adminNote}</p>}
            <p className="text-xs text-fg-subtle">
              {r.customer?.name} · {formatStoreDate(r.createdAt)}
            </p>
            {actions(r)}
          </article>
        ))}
      </div>

      <Pagination page={page} totalPages={totalPages} onChange={(p) => setUrl({ page: p })} />

      <Modal
        open={Boolean(review)}
        onClose={() => setReview(null)}
        title={review ? `${t(REVIEW_TITLE[review.decision][review.request.type === "EXCHANGE" ? "exchange" : "return"])} — ${review.request.order?.orderNumber ?? ""}` : ""}
        widthClassName={review?.decision === "APPROVED" && review.request.type === "EXCHANGE" ? "max-w-xl" : "max-w-md"}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setReview(null)}>
              Cancel
            </Button>
            <Button
              variant={review?.decision === "REJECTED" ? "destructive" : "primary"}
              size="sm"
              loading={reviewMutation.isPending}
              disabled={(review?.decision === "APPROVED" && review.request.type === "EXCHANGE" && !exchangeReady) || (review?.decision === "REJECTED" && note.trim().length < 3)}
              onClick={() => review && reviewMutation.mutate({ id: review.request.id, decision: review.decision, adminNote: note.trim() || null })}
            >
              {review?.decision === "APPROVED" ? "Approve" : "Reject"}
            </Button>
          </>
        }
      >
        {review && (
          <div className="space-y-4">
            <p className="text-sm text-fg">
              <span className="font-medium"><UiText>Reason:</UiText></span> {review.request.reason}
              {review.request.note && <span className="block text-fg-muted">{review.request.note}</span>}
            </p>
            {review.decision === "APPROVED" && review.request.type === "EXCHANGE" ? (
              <ExchangeReview request={review.request} compensation={compensation} onCompensation={setCompensation} onReady={setExchangeReady} />
            ) : review.decision === "APPROVED" ? (
              <div className="space-y-3">
              <div className="ui-inset bg-surface-muted p-3.5">
                <p className="mb-2 text-xs font-semibold text-fg-muted"><UiText>What happens</UiText></p>
                <ul className="list-disc space-y-1 pl-4 text-sm text-fg">
                  {approvalEffects(review.request).map((effect) => (
                    <li key={effect}><UiText>{effect}</UiText></li>
                  ))}
                </ul>
              </div>
              <label className="ui-inset flex min-h-11 items-start gap-2.5 p-3 text-sm text-fg">
                <input type="checkbox" className="mt-1" checked={compensation === "STORE_CREDIT"} onChange={(e) => setCompensation(e.target.checked ? "STORE_CREDIT" : undefined)} />
                <span>
                  <UiText>Give what was paid back as Store Balance now</UiText>
                  <span className="block text-xs text-fg-muted"><UiText>Otherwise it stays as a refund due, to record once you&apos;ve sent the money.</UiText></span>
                </span>
              </label>
              </div>
            ) : (
              <p className="text-sm text-fg-muted"><UiText>The order is left unchanged. The customer can see the decision on their order.</UiText></p>
            )}
            <Field
              htmlFor="review-note"
              label={review.decision === "REJECTED" ? "Reason" : "Note (optional)"}
              required={review.decision === "REJECTED"}
              hint={review.decision === "REJECTED" ? "The customer sees this on their order." : "Saved on the request."}
            >
              <Textarea id="review-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        )}
      </Modal>
    </ListPage>
  );
}
