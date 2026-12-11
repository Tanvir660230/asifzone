"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PackagePlus, Boxes } from "lucide-react";
import type { StickerFillLine, StickerFillMode } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import * as warehouseApi from "@/lib/api/warehouse";
import { formatCount } from "@/lib/format";

/**
 * Stickers from stock (print & packing phase 3): one tap loads the new pieces not stickered yet, or every piece on the
 * shelf (pieces kept for orders not yet packed count — they are on the shelf), for all products or one.
 */
export function StickerFill({ onFill }: { onFill: (lines: StickerFillLine[], what: string) => void }) {
  const [productId, setProductId] = useState("");
  const fresh = useQuery({ queryKey: ["warehouse", "sticker-fill", "new"], queryFn: ({ signal }) => warehouseApi.getStickerFill("new", { signal }) });
  const shelf = useQuery({ queryKey: ["warehouse", "sticker-fill", "shelf"], queryFn: ({ signal }) => warehouseApi.getStickerFill("shelf", { signal }) });

  const products = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of shelf.data?.lines ?? []) seen.set(l.variant.productId, l.variant.productName);
    for (const l of fresh.data?.lines ?? []) seen.set(l.variant.productId, l.variant.productName);
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [shelf.data, fresh.data]);

  const pick = (lines: StickerFillLine[] | undefined) => (lines ?? []).filter((l) => !productId || l.variant.productId === productId);
  const pieces = (lines: StickerFillLine[]) => lines.reduce((n, l) => n + l.quantity, 0);
  const freshLines = pick(fresh.data?.lines);
  const shelfLines = pick(shelf.data?.lines);
  const load = (mode: StickerFillMode, lines: StickerFillLine[]) =>
    onFill(lines, mode === "new" ? "new stock" : "everything on the shelf");

  return (
    <Card className="space-y-3 p-4" data-testid="sticker-fill">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-fg">Fill from stock</h2>
          <p className="text-xs text-fg-muted">One sticker per piece. Replaces the list below.</p>
        </div>
        {products.length > 1 && (
          <Select aria-label="Which product" value={productId} onChange={(e) => setProductId(e.target.value)} className="w-full sm:w-56">
            <option value="">All products</option>
            {products.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" disabled={!freshLines.length} loading={fresh.isLoading} onClick={() => load("new", freshLines)} data-testid="fill-new">
          <PackagePlus size={14} /> New stock {freshLines.length ? `· ${formatCount(pieces(freshLines))} pcs` : ""}
        </Button>
        <Button variant="outline" disabled={!shelfLines.length} loading={shelf.isLoading} onClick={() => load("shelf", shelfLines)} data-testid="fill-shelf">
          <Boxes size={14} /> Everything on the shelf {shelfLines.length ? `· ${formatCount(pieces(shelfLines))} pcs` : ""}
        </Button>
      </div>
      {(fresh.isError || shelf.isError) && <p className="text-xs text-danger-700">Stock didn&apos;t load. Reopen the page to try again.</p>}
      {fresh.isSuccess && !freshLines.length && <p className="text-xs text-fg-muted">No new stock waiting for stickers in the last 14 days.</p>}
    </Card>
  );
}
