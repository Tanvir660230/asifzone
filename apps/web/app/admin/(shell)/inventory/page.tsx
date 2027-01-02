"use client";

import { Table, TableContainer, TableHead, TableHeaderCell } from "@/components/ui/table";
import { formatVariantLabel } from "@clothing-brand/shared";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { ListPage } from "@/components/admin/patterns/list-page";
import { TableSkeleton } from "@/components/admin/table-skeleton";
import { PageSizeSelect } from "@/components/admin/page-size-select";
import { Pagination } from "@/components/admin/pagination";
import { AdjustStockModal, type AdjustStockPrefill } from "@/components/admin/adjust-stock-modal";
import { StockLevels } from "@/components/admin/inventory/stock-levels";
import { SegmentedControl } from "@/components/ui/tabs";
import { useCapability } from "@/hooks/use-capability";
import * as inventoryApi from "@/lib/api/inventory";
import { cn } from "@/lib/utils";
import { formatStoreDateTime } from "@/lib/format";
import { ReverseMovement } from "@/components/admin/inventory/reverse-movement";
import type { StockMovement } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { stockReasonLabel } from "@/lib/admin/stock-reasons";

const REASONS = ["ORDER", "CANCELLATION", "RETURN", "RESTOCK", "ADJUSTMENT", "IMPORT", "DAMAGED", "LOST"] as const;

const REASON_BADGE: Partial<Record<StockMovement["reason"], string>> = {
  ORDER: "bg-surface-hover text-fg",
  RESTOCK: "bg-success-100 text-success-fg",
  ADJUSTMENT: "bg-warning-100 text-warning-fg",
  RETURN: "bg-info-100 text-info-fg",
  CANCELLATION: "bg-info-100 text-info-fg",
  IMPORT: "bg-surface-hover text-fg",
  DAMAGED: "bg-danger-100 text-danger-fg",
  LOST: "bg-danger-100 text-danger-fg",
};

export default function InventoryPage() {
  const say = useUiWords();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [reason, setReason] = useState("");
  const variantId = searchParams.get("variantId") ?? undefined;
  const productId = searchParams.get("productId") ?? undefined;
  // Stock levels first; the ledger when asked for (?tab=movements), or when a deep link names a variant or product.
  const tab = searchParams.get("tab") === "movements" || variantId || productId ? "movements" : "levels";
  const canAdjust = useCapability("inventory.adjust");
  function setTab(next: "levels" | "movements") {
    router.push(next === "movements" ? "/admin/inventory?tab=movements" : "/admin/inventory");
  }

  const { data, isLoading } = useQuery({
    queryKey: ["stock-movements", { page, pageSize, reason, variantId, productId }],
    queryFn: () =>
      inventoryApi.listStockMovements({
        page,
        pageSize,
        reason: (reason || undefined) as never,
        variantId,
        productId,
      }),
  });

  const [showAdjust, setShowAdjust] = useState(false);
  const [adjustPrefill, setAdjustPrefill] = useState<AdjustStockPrefill | null>(null);
  const [showReconciliation, setShowReconciliation] = useState(false);

  const reconciliationQuery = useQuery({
    queryKey: ["stock-reconciliation"],
    queryFn: inventoryApi.getStockReconciliation,
    enabled: false,
  });

  function invalidateMovements() {
    queryClient.invalidateQueries({ queryKey: ["stock-movements"] });
    queryClient.invalidateQueries({ queryKey: ["stock-levels"] });
    queryClient.invalidateQueries({ queryKey: ["stock-reconciliation"] });
  }

  function openAdjust(prefill: AdjustStockPrefill | null = null) {
    setAdjustPrefill(prefill);
    setShowAdjust(true);
  }

  return (
    <ListPage
      title="Stock history & adjustments"
      action={
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setShowReconciliation(true);
              reconciliationQuery.refetch();
            }}
          >
            <ShieldCheck size={16} /> Check integrity
          </Button>
          <Button variant="primary" onClick={() => openAdjust(null)}>
            <Plus size={16} /> Adjust stock
          </Button>
        </div>
      }
      tabs={false}
      filters={
        <SegmentedControl
          aria-label={say("Inventory view")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "levels", label: "Stock levels" },
            { value: "movements", label: "Movements" },
          ]}
        />
      }
    >
      {tab === "levels" && <StockLevels onAdjust={(prefill) => openAdjust(prefill)} canAdjust={canAdjust} />}

      {tab === "movements" && (
      <>
      {(variantId || productId) && (
        <div className="ui-card mb-4 flex items-center gap-2 px-3 py-2 text-sm text-fg-muted">
          <span><UiText>{variantId ? "Filtered to a specific variant." : "Filtered to a specific product."}</UiText></span>
          <button onClick={() => router.replace("/admin/inventory?tab=movements")} className="text-accent underline">
            <UiText>Clear filter</UiText>
          </button>
        </div>
      )}

      <div className="mb-4 flex items-center justify-between gap-2">
        <Select
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setPage(1);
          }}
          className="w-48"
        >
          <option value=""><UiText>All reasons</UiText></option>
          {REASONS.map((r) => (
            <option key={r} value={r}>
              {say(stockReasonLabel(r))}
            </option>
          ))}
        </Select>
        <PageSizeSelect
          value={pageSize}
          onChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </div>

      {/* sm and up: the table below. Below sm: a card list (below that) — same split as the other
          admin list pages. */}
      <TableContainer className="hidden lg:block">
        <Table>
            <TableHead>
              <tr>
                <TableHeaderCell>Date</TableHeaderCell>
                <TableHeaderCell>Product</TableHeaderCell>
                <TableHeaderCell>Reason</TableHeaderCell>
                <TableHeaderCell align="right">Change</TableHeaderCell>
                <TableHeaderCell>Order</TableHeaderCell>
                <TableHeaderCell>Admin</TableHeaderCell>
                <TableHeaderCell>Note</TableHeaderCell>
                <TableHeaderCell><span className="sr-only"><UiText>Correction</UiText></span></TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {isLoading && <TableSkeleton rows={8} cols={8} />}
              {!isLoading && data?.items.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-fg-subtle">
                    <UiText>No stock movements yet.</UiText>
                  </td>
                </tr>
              )}
              {data?.items.map((m) => (
                <tr key={m.id} className="ui-table-row">
                  <td className="px-4 py-3 text-fg-muted">{formatStoreDateTime(m.createdAt)}</td>
                  <td className="px-4 py-3">
                    {m.variant ? (
                      <>
                        <div>{m.variant.product.name}</div>
                        <div className="text-xs text-fg-subtle">
                          {[m.variant.sku, formatVariantLabel(m.variant.size, m.variant.color, "/")].filter(Boolean).join(" · ")}
                        </div>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Badge className={REASON_BADGE[m.reason] ?? "bg-surface-hover text-fg"}><UiText>{stockReasonLabel(m.reason)}</UiText></Badge>
                  </td>
                  <td className={`px-4 py-3 text-right font-medium ${m.change > 0 ? "text-success-fg" : "text-danger-fg"}`}>
                    {m.change > 0 ? `+${m.change}` : m.change}
                  </td>
                  <td className="px-4 py-3">
                    {m.orderId ? (
                      <Link href={`/admin/orders/${m.orderId}`} className="text-fg-muted hover:underline">
                        <UiText>View</UiText>
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3 text-fg-muted">{m.admin?.name ?? say("System")}</td>
                  <td className="px-4 py-3 text-fg-muted">{m.note ?? "—"}</td>
                  <td className="px-4 py-3 text-right"><ReverseMovement movement={m} /></td>
                </tr>
              ))}
            </tbody>
        </Table>
      </TableContainer>

      <div className="ui-card overflow-hidden lg:hidden">
        {isLoading &&
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className={cn("animate-pulse border-t border-line-subtle p-3.5", i === 0 && "border-t-0")}>
              <div className="h-3.5 w-2/3 rounded bg-surface-hover" />
              <div className="mt-3 h-3 w-1/3 rounded bg-surface-muted" />
            </div>
          ))}
        {!isLoading && data?.items.length === 0 && (
          <p className="px-4 py-10 text-center text-fg-subtle"><UiText>No stock movements yet.</UiText></p>
        )}
        {data?.items.map((m) => (
          <div key={m.id} className="border-t border-line-subtle p-3.5 first:border-t-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {m.variant ? (
                  <>
                    <p className="truncate font-medium text-fg">{m.variant.product.name}</p>
                    <p className="truncate text-xs text-fg-subtle">
                      {[m.variant.sku, formatVariantLabel(m.variant.size, m.variant.color, "/")].filter(Boolean).join(" · ")}
                    </p>
                  </>
                ) : (
                  <p className="text-fg-subtle">—</p>
                )}
              </div>
              <span className={cn("shrink-0 font-medium", m.change > 0 ? "text-success-fg" : "text-danger-fg")}>
                {m.change > 0 ? `+${m.change}` : m.change}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-2.5 text-xs text-fg-muted">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={REASON_BADGE[m.reason] ?? "bg-surface-hover text-fg"}><UiText>{stockReasonLabel(m.reason)}</UiText></Badge>
                <span>{formatStoreDateTime(m.createdAt)}</span>
              </div>
              <span className="flex items-center gap-2">
                {m.orderId && (
                  <Link href={`/admin/orders/${m.orderId}`} className="text-fg-muted hover:underline">
                    <UiText>View order</UiText>
                  </Link>
                )}
                <ReverseMovement movement={m} />
              </span>
            </div>
            {(m.admin?.name || m.note) && (
              <div className="mt-2 text-xs text-fg-muted">
                {m.admin?.name ?? say("System")}
                {m.note ? ` — ${m.note}` : ""}
              </div>
            )}
          </div>
        ))}
      </div>

      {data && data.total > data.pageSize && (
        <Pagination page={page} totalPages={Math.ceil(data.total / data.pageSize)} onChange={setPage} />
      )}
      </>
      )}

      <AdjustStockModal
        open={showAdjust}
        onClose={() => setShowAdjust(false)}
        prefill={adjustPrefill}
        onSuccess={invalidateMovements}
      />

      <Modal open={showReconciliation} onClose={() => setShowReconciliation(false)} title="Stock integrity check">
        {reconciliationQuery.isFetching && <p className="text-sm text-fg-muted"><UiText>Checking every variant against its ledger…</UiText></p>}
        {!reconciliationQuery.isFetching && reconciliationQuery.data && (
          reconciliationQuery.data.discrepancies.length === 0 ? (
            <p className="text-sm text-success-fg"><UiText>Everything matches — no drift found.</UiText></p>
          ) : (
            <ul className="space-y-2">
              {reconciliationQuery.data.discrepancies.map((d) => (
                <li
                  key={d.variantId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-warning-line bg-warning-soft/60 px-3 py-2 text-sm"
                >
                  <div>
                    <div className="font-medium text-fg">
                      {d.productName} — {d.sku}
                    </div>
                    <div className="text-fg-muted">
                      <UiText>Stock shows {d.currentStock}, ledger says {d.ledgerSum}</UiText>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setShowReconciliation(false);
                      openAdjust({ variantId: d.variantId, label: `${d.productName} — ${d.sku} (${say(`currently ${d.currentStock}`)})` });
                    }}
                  >
                    Adjust
                  </Button>
                </li>
              ))}
            </ul>
          )
        )}
      </Modal>
    </ListPage>
  );
}
