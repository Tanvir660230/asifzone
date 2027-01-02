"use client";

import { formatVariantLabel } from "@clothing-brand/shared";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { AdjustStockInput, ManualStockReason } from "@clothing-brand/shared";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import * as inventoryApi from "@/lib/api/inventory";
import * as productsApi from "@/lib/api/products";
import { ApiError } from "@/lib/api-client";
import { UiText } from "@/components/ui/ui-text";

export interface AdjustStockPrefill {
  variantId: string;
  label: string;
}

interface AdjustStockModalProps {
  open: boolean;
  onClose: () => void;
  /** Skips the product/variant picker and adjusts this exact variant — used by the Check Integrity
   * panel's one-click "Adjust" link, which already knows which variant drifted. */
  prefill?: AdjustStockPrefill | null;
  onSuccess: () => void;
}

export function AdjustStockModal({ open, onClose, prefill, onSuccess }: AdjustStockModalProps) {
  const [search, setSearch] = useState("");
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [delta, setDelta] = useState<string>("");
  const [reason, setReason] = useState<ManualStockReason>("ADJUSTMENT");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The server refused an increase: once stock costing is live new stock comes in through Stock › Bought or Filled.
  const [viaHub, setViaHub] = useState(false);

  const searchQuery = useQuery({
    queryKey: ["inventory-product-search", search],
    queryFn: ({ signal }) => productsApi.listProducts({ search, pageSize: 8 }, { signal }),
    enabled: !prefill && search.trim().length > 1,
  });

  const selectedProduct = searchQuery.data?.items.find((p) => p.id === selectedProductId);

  const adjustMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: ({ variantId, input }: { variantId: string; input: AdjustStockInput }) =>
      inventoryApi.adjustStock(variantId, input),
  });

  function reset() {
    setSearch("");
    setSelectedProductId(null);
    setSelectedVariantId(null);
    setDelta("");
    setReason("ADJUSTMENT");
    setNote("");
    setError(null);
    setViaHub(false);
  }

  function handleClose() {
    reset();
    onClose();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setViaHub(false);

    const variantId = prefill?.variantId ?? selectedVariantId;
    if (!variantId) {
      setError("Pick a product and variant first");
      return;
    }
    const parsedDelta = Number(delta);
    if (delta.trim() === "" || Number.isNaN(parsedDelta) || parsedDelta === 0) {
      setError("Enter a non-zero quantity change (e.g. 10 or -3)");
      return;
    }

    try {
      await adjustMutation.mutateAsync({ variantId, input: { delta: parsedDelta, reason, note: note.trim() || null } });
      toast.success("Stock adjusted");
      onSuccess();
      handleClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to adjust stock");
      setViaHub(err instanceof ApiError && (err.details as { code?: string } | undefined)?.code === "STOCK_VIA_HUB");
    }
  }

  return (
    <Modal open={open} onClose={handleClose} title="Adjust stock">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="space-y-1 text-sm text-danger-fg" role="alert">
            <p>{error}</p>
            {viaHub && <Link href="/admin/stock" className="font-medium underline underline-offset-2"><UiText>Open Stock</UiText></Link>}
          </div>
        )}

        {prefill ? (
          <div className="ui-inset bg-surface-muted px-3 py-2 text-sm text-fg">{prefill.label}</div>
        ) : (
          <>
            <div>
              <Label htmlFor="stock-product-search">Product</Label>
              <Input
                id="stock-product-search"
                placeholder="Search by product name…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSelectedProductId(null);
                  setSelectedVariantId(null);
                }}
              />
              {search.trim().length > 1 && !selectedProductId && (
                <div className="ui-inset mt-1 max-h-40 overflow-y-auto">
                  {searchQuery.isLoading ? (
                    <p className="px-3 py-2 text-xs text-fg-subtle"><UiText>Searching…</UiText></p>
                  ) : searchQuery.data && searchQuery.data.items.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-fg-subtle"><UiText>No matches.</UiText></p>
                  ) : (
                    searchQuery.data?.items.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => {
                          setSelectedProductId(p.id);
                          setSelectedVariantId(null);
                        }}
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-muted"
                      >
                        {p.name}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {selectedProduct && (
              <div>
                <Label htmlFor="stock-variant-select">Variant</Label>
                <Select
                  id="stock-variant-select"
                  value={selectedVariantId ?? ""}
                  onChange={(e) => setSelectedVariantId(e.target.value || null)}
                >
                  <option value=""><UiText>Select a variant…</UiText></option>
                  {selectedProduct.variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      <UiText>{v.sku} — {formatVariantLabel(v.size, v.color, "/") || "Default"} (current: {v.stock})</UiText>
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label htmlFor="stock-delta">Quantity change</Label>
            <Input
              id="stock-delta"
              type="number"
              placeholder="e.g. 10 or -3"
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="stock-reason">Reason</Label>
            <Select id="stock-reason" value={reason} onChange={(e) => setReason(e.target.value as ManualStockReason)}>
              <option value="ADJUSTMENT"><UiText>Adjustment / correction</UiText></option>
              <option value="RESTOCK"><UiText>Restock (only before stock costing starts — then use Stock › Record purchase)</UiText></option>
              <option value="DAMAGED"><UiText>Damaged (write-off — enter a negative number)</UiText></option>
              <option value="LOST"><UiText>Lost / shrinkage (write-off — enter a negative number)</UiText></option>
            </Select>
          </div>
        </div>

        <div>
          <Label htmlFor="stock-note">Note (optional)</Label>
          <Textarea id="stock-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={handleClose}>
            Cancel
          </Button>
          <Button type="submit" variant="brass" disabled={adjustMutation.isPending}>
            {adjustMutation.isPending ? "Saving…" : "Adjust stock"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
