"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PackagePlus, Boxes, Undo2 } from "lucide-react";
import type { StickerFillLine, StickerFillMode } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import * as warehouseApi from "@/lib/api/warehouse";
import { SegmentedControl } from "@/components/ui/tabs";
import { formatCount } from "@/lib/format";
import { UiText } from "@/components/ui/ui-text";

/**
 * Stickers from stock (print & packing phase 3): one tap loads the new pieces not stickered yet, or every piece on the
 * shelf (pieces kept for orders not yet packed count — they are on the shelf), for all products or one. Returned pieces
 * have their own button: the packet is torn open to check them, so each needs a new sticker (owner 2026-12-25).
 */
export function StickerFill({ onFill }: { onFill: (lines: StickerFillLine[], what: string) => void }) {
  const [productId, setProductId] = useState("");
  const fresh = useQuery({ queryKey: ["warehouse", "sticker-fill", "new"], queryFn: ({ signal }) => warehouseApi.getStickerFill("new", { signal }) });
  const shelf = useQuery({ queryKey: ["warehouse", "sticker-fill", "shelf"], queryFn: ({ signal }) => warehouseApi.getStickerFill("shelf", { signal }) });

  const [days, setDays] = useState<"1" | "3" | "7">("3");
  const returned = useQuery({ queryKey: ["warehouse", "sticker-fill", "returned", days], queryFn: ({ signal }) => warehouseApi.getStickerFill("returned", { signal, days: Number(days) }), placeholderData: (p) => p });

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
  const returnedLines = pick(returned.data?.lines);
  const load = (mode: StickerFillMode, lines: StickerFillLine[]) =>
    onFill(lines, mode === "new" ? "new stock" : mode === "returned" ? "returned pieces" : "everything on the shelf");

  return (
    <Card className="space-y-3 p-4" data-testid="sticker-fill">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="ui-subheading"><UiText>Fill from stock</UiText></h2>
          <p className="text-xs text-fg-muted"><UiText>One sticker per piece. Replaces the list below.</UiText></p>
        </div>
        {products.length > 1 && (
          <Select aria-label="Which product" value={productId} onChange={(e) => setProductId(e.target.value)} className="w-full sm:w-56">
            <option value=""><UiText>All products</UiText></option>
            {products.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button variant="outline" disabled={!freshLines.length} loading={fresh.isLoading} onClick={() => load("new", freshLines)} data-testid="fill-new">
          <PackagePlus size={14} /> {`New stock${freshLines.length ? ` · ${formatCount(pieces(freshLines))} pcs` : ""}`}
        </Button>
        <Button variant="outline" disabled={!returnedLines.length} loading={returned.isLoading} onClick={() => load("returned", returnedLines)} data-testid="fill-returned">
          <Undo2 size={14} /> {`Returned${returnedLines.length ? ` · ${formatCount(pieces(returnedLines))} pcs` : ""}`}
        </Button>
        <Button variant="outline" disabled={!shelfLines.length} loading={shelf.isLoading} onClick={() => load("shelf", shelfLines)} data-testid="fill-shelf">
          <Boxes size={14} /> {`Everything on the shelf${shelfLines.length ? ` · ${formatCount(pieces(shelfLines))} pcs` : ""}`}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <UiText>Returned in the last</UiText>
        <SegmentedControl aria-label="Returned in the last" value={days} onChange={setDays} options={[{ value: "1", label: "1 day" }, { value: "3", label: "3 days" }, { value: "7", label: "7 days" }]} />
      </div>
      {(fresh.isError || shelf.isError || returned.isError) && <p className="text-xs text-danger-fg"><UiText>Stock didn&apos;t load. Reopen the page to try again.</UiText></p>}
      {fresh.isSuccess && !freshLines.length && <p className="text-xs text-fg-muted"><UiText>No new stock waiting for stickers in the last 14 days.</UiText></p>}
    </Card>
  );
}
