"use client";

import { useState } from "react";
import { attentionKeys } from "@/lib/query-keys";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, MessageSquareText, Phone, Quote, Trash2, X } from "lucide-react";
import type { ProductReview, ReviewStatus } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/tabs";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { DataTable, type DataTableColumn, type DataTableRowAction } from "@/components/admin/data-table";
import { CallLink } from "@/components/admin/softphone/call-link";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSizeSelect } from "@/components/admin/page-size-select";
import { StarRating } from "@/components/storefront/star-rating";
import { ReviewPhotoStrip } from "@/components/storefront/review-photos";
import * as adminReviewsApi from "@/lib/api/admin-reviews";
import { ApiError } from "@/lib/api-client";
import { formatStoreDate, approvalStatusBadgeVariant } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const PAGE_SIZE = 20;

type TabValue = "CHECK" | "LOW" | ReviewStatus | "ALL";

/** 5★ reviews from real buyers publish themselves (API: initialReviewStatus), so what waits here is 3–4★, photos, links
 * and unverified buyers ("To check"), and 1–2★, which are complaints to call about before deciding ("Low ratings"). */
const TABS: Array<{ label: string; value: TabValue; query: { status?: ReviewStatus; ratingMin?: number; ratingMax?: number } }> = [
  { label: "To check", value: "CHECK", query: { status: "PENDING", ratingMin: 3 } },
  { label: "Low ratings", value: "LOW", query: { status: "PENDING", ratingMax: 2 } },
  { label: "Approved", value: "APPROVED", query: { status: "APPROVED" } },
  { label: "Rejected", value: "REJECTED", query: { status: "REJECTED" } },
  { label: "All", value: "ALL", query: {} },
];

type Review = ProductReview;

export default function AdminReviewsPage() {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabValue>("CHECK");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const current = TABS.find((x) => x.value === tab)!;

  const { data, isLoading, error: loadError, refetch } = useQuery({
    queryKey: ["admin-reviews", tab, page, pageSize],
    queryFn: () => adminReviewsApi.listReviewsAdmin({ ...current.query, page, pageSize }),
  });
  // Waiting counts on the two queue tabs: one row each, only the totals are read.
  const waiting = useQuery({
    queryKey: ["admin-reviews", "waiting-counts"],
    queryFn: async () => {
      const [check, low] = await Promise.all(
        [TABS[0]!, TABS[1]!].map((x) => adminReviewsApi.listReviewsAdmin({ ...x.query, page: 1, pageSize: 1 })),
      );
      return { CHECK: check!.total, LOW: low!.total } as Partial<Record<TabValue, number>>;
    },
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-reviews"] });
    queryClient.invalidateQueries({ queryKey: attentionKeys.all });
  };
  const failed = (fallback: string) => (err: unknown) => toast.error(err instanceof ApiError ? err.message : fallback);

  const moderateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "APPROVED" | "REJECTED" }) => adminReviewsApi.moderateReview(id, status),
    onSuccess: (_, { status }) => {
      refresh();
      toast.success(status === "APPROVED" ? "Review is live" : "Review hidden");
    },
    onError: failed("Failed to update review"),
  });

  const featureMutation = useMutation({
    mutationFn: ({ id, canFeature }: { id: string; canFeature: boolean }) => adminReviewsApi.setReviewFeature(id, canFeature),
    onSuccess: (_, { canFeature }) => {
      refresh();
      toast.success(canFeature ? "This review can be quoted again" : "Stays in the list, no longer quoted on its own");
    },
    onError: failed("Failed to update review"),
  });

  const bulkMutation = useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: "APPROVED" | "REJECTED" }) => adminReviewsApi.bulkModerateReviews(ids, status),
    onSuccess: ({ updated }, { status }) => {
      setSelected(new Set());
      refresh();
      toast.success(`${updated} ${updated === 1 ? "review" : "reviews"} ${status === "APPROVED" ? "live" : "hidden"}`);
    },
    onError: failed("Failed to update reviews"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => adminReviewsApi.deleteReview(id),
    onSuccess: () => {
      refresh();
      toast.success("Review deleted");
    },
    onError: failed("Failed to delete review"),
  });

  async function handleDelete(id: string) {
    if (!(await confirm("Permanently delete this review? This can't be undone."))) return;
    deleteMutation.mutate(id);
  }

  function goTo(next: { tab?: TabValue; page?: number; pageSize?: number }) {
    if (next.tab) setTab(next.tab);
    if (next.pageSize) setPageSize(next.pageSize);
    setPage(next.page ?? 1);
    setSelected(new Set());
  }

  const columns: DataTableColumn<Review>[] = [
    { id: "product", header: "Product", card: "title", className: "w-48", cell: (r) => <span className="font-medium text-fg">{r.product?.name ?? "—"}</span> },
    {
      id: "customer",
      header: "Customer",
      cell: (r) => (
        <div className="text-fg-muted">
          {r.customerName}
          {r.isVerifiedPurchase && <div className="text-xs text-fg-subtle"><UiText>Verified purchase</UiText></div>}
          {r.rating <= 2 && r.status === "PENDING" && r.customer?.phone && (
            <CallLink
              phone={r.customer.phone}
              name={r.customerName}
              className={buttonVariants({ variant: "outline", size: "sm", className: "mt-1.5 min-h-[36px]" })}
              aria-label={fill(t("Call {name} about this review"), { name: r.customerName })}
            >
              <Phone className="h-3.5 w-3.5" aria-hidden />
              <UiText>Call</UiText>
            </CallLink>
          )}
        </div>
      ),
    },
    { id: "rating", header: "Rating", cell: (r) => <StarRating value={r.rating} /> },
    {
      id: "review",
      header: "Review",
      card: "wide",
      className: "min-w-[18rem]",
      cell: (r) => (
        <div className="max-w-md text-fg-muted">
          {r.title && <p className="font-medium text-fg">{r.title}</p>}
          {r.body ? <p className="line-clamp-3">{r.body}</p> : <p className="italic text-fg-subtle"><UiText>Stars only, no words</UiText></p>}
          {/* Customer photos: checked here before approval, since approving publishes them too. */}
          <ReviewPhotoStrip images={r.images ?? []} author={r.customerName} />
        </div>
      ),
    },
    { id: "date", header: "Date", cell: (r) => <span className="whitespace-nowrap text-fg-muted">{formatStoreDate(r.createdAt)}</span> },
    {
      id: "status",
      header: "Status",
      cell: (r) => (
        <div className="flex flex-col items-start gap-1">
          <Badge variant={approvalStatusBadgeVariant(r.status)} dot>
            <UiText>{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</UiText>
          </Badge>
          {/* Listed, but never the quote beside the order form or on the homepage. */}
          {r.canFeature === false && <span className="text-xs text-fg-subtle"><UiText>Not quoted</UiText></span>}
        </div>
      ),
    },
  ];
  const rowActions = (r: Review): DataTableRowAction<Review>[] => [
    ...(r.status !== "APPROVED" ? [{ label: "Approve", icon: Check, onSelect: () => moderateMutation.mutate({ id: r.id, status: "APPROVED" }) }] : []),
    ...(r.status !== "REJECTED" ? [{ label: "Reject", icon: X, onSelect: () => moderateMutation.mutate({ id: r.id, status: "REJECTED" }) }] : []),
    // A written, approved review is what the landing page and homepage may quote; the owner can keep one out of that.
    ...(r.status === "APPROVED" && r.body.trim()
      ? [
          r.canFeature === false
            ? { label: "Allow as a quote", icon: Quote, onSelect: () => featureMutation.mutate({ id: r.id, canFeature: true }) }
            : { label: "Don't quote this", icon: Quote, onSelect: () => featureMutation.mutate({ id: r.id, canFeature: false }) },
        ]
      : []),
    { label: "Delete", icon: Trash2, destructive: true, onSelect: () => void handleDelete(r.id) },
  ];

  const bulkActions = (rows: Review[]) => {
    const ids = rows.map((r) => r.id);
    const busy = bulkMutation.isPending;
    return (
      <>
        {rows.some((r) => r.status !== "APPROVED") && (
          <Button size="sm" loading={busy && bulkMutation.variables?.status === "APPROVED"} disabled={busy} onClick={() => bulkMutation.mutate({ ids, status: "APPROVED" })}>
            <Check className="h-4 w-4" aria-hidden />
            Approve {rows.length}
          </Button>
        )}
        {rows.some((r) => r.status !== "REJECTED") && (
          <Button size="sm" variant="outline" loading={busy && bulkMutation.variables?.status === "REJECTED"} disabled={busy} onClick={() => bulkMutation.mutate({ ids, status: "REJECTED" })}>
            <X className="h-4 w-4" aria-hidden />
            Reject {rows.length}
          </Button>
        )}
      </>
    );
  };

  const emptyTitle = tab === "CHECK" ? "Nothing waiting for review" : tab === "LOW" ? "No low ratings waiting" : "No reviews here";

  return (
    <ListPage
      title="Reviews"
      description="5★ reviews from real buyers go live on their own. The rest wait here: tick several to approve or reject them together."
      filters={
        <SegmentedControl
          aria-label={t("Which reviews")}
          value={tab}
          onChange={(value) => goTo({ tab: value })}
          options={TABS.map((x) => {
            const n = waiting.data?.[x.value];
            return { value: x.value, label: n ? `${x.label} · ${n}` : x.label };
          })}
        />
      }
      filtersEnd={<PageSizeSelect value={pageSize} onChange={(size) => goTo({ pageSize: size })} />}
    >
      {tab === "LOW" && (data?.total ?? 0) > 0 && (
        <p className="text-sm text-fg-muted"><UiText>1–2★ usually means something went wrong with the order. Call first; once it&apos;s sorted, approve or reject.</UiText></p>
      )}
      <DataTable<Review>
        caption={t("Reviews")}
        columns={columns}
        rows={isLoading ? undefined : data?.items}
        getRowId={(row) => row.id}
        loading={isLoading}
        error={loadError}
        onRetry={() => void refetch()}
        empty={<EmptyState icon={MessageSquareText} title={emptyTitle} variant="bordered" />}
        page={page}
        pageSize={pageSize}
        total={data?.total}
        onPageChange={(p) => goTo({ page: p })}
        selectedIds={selected}
        onSelectionChange={setSelected}
        bulkActions={bulkActions}
        rowActions={rowActions}
      />
      {confirmDialog}
    </ListPage>
  );
}
