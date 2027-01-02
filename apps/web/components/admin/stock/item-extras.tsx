"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import type { StockListItem } from "@/lib/api/stock-smart";
import { addLot, deleteLot, getSizeCurve, listLots, planKeys } from "@/lib/api/stock-plan";
import { formatBookDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { num } from "./stock-shared";
import { UiText } from "@/components/ui/ui-text";

/**
 * More about one item (stock page phases 3 + 6, owner 2026-12-02): where its count stands, its expiry lots, and — for a
 * product sold in sizes — how a new batch splits across them by what sells.
 */

/** A count still open shows its figure beside the books; else when it was last counted. */
export function CountState({ item }: { item: StockListItem }) {
  if (item.counting) {
    const diff = item.counting.good - item.figures.onShelf;
    return (
      <div className="rounded-xl bg-info-soft px-3 py-2.5 text-sm text-info-fg" data-testid="stock-item-counting">
        Counted <b>{num(item.counting.good)}</b> in “{item.counting.name}” — books say {num(item.figures.onShelf)}
        {diff !== 0 ? ` (${diff > 0 ? "+" : ""}${num(diff)})` : ""}. Not final yet.{" "}
        <Link href={`/admin/stock/count/${item.counting.sessionId}`} className="font-medium underline underline-offset-4"><UiText>Open the count</UiText></Link>
      </div>
    );
  }
  return <p className="text-xs text-fg-muted" data-testid="stock-item-last-counted">{item.lastCountedOn ? `Last counted ${formatBookDate(item.lastCountedOn)}` : "Never counted"}</p>;
}

/** Expiry lots: "this many came in, they expire on this day" — what is left of each assumes the earliest went first. */
export function LotsSection({ item, canAdjust }: { item: StockListItem; canAdjust: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: planKeys.lots(item.variantId), queryFn: () => listLots(item.variantId) });
  const [adding, setAdding] = useState(false);
  const [qty, setQty] = useState("");
  const [expires, setExpires] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["stock-hub"] });
  const add = useMutation({
    mutationFn: () => addLot({ variantId: item.variantId, quantity: Number(qty), expiresOn: expires }),
    onSuccess: () => {
      toast.success("Lot added");
      setAdding(false);
      setQty("");
      setExpires("");
      void refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't add the lot")),
  });
  const remove = useMutation({ mutationFn: deleteLot, onSuccess: () => void refresh(), onError: (err) => toast.error(getErrorMessage(err, "Couldn't remove it")) });
  const lots = q.data?.lots ?? [];
  if (!lots.length && !canAdjust) return null;
  return (
    <section aria-labelledby={`lots-${item.variantId}`} className="space-y-2" data-testid="stock-item-lots">
      <div className="flex items-center justify-between gap-2">
        <h3 id={`lots-${item.variantId}`} className="ui-subheading"><UiText>Expiry dates</UiText></h3>
        {canAdjust && !adding && <Button size="sm" variant="ghost" onClick={() => setAdding(true)} data-testid="stock-item-lot-add">Add a lot</Button>}
      </div>
      {lots.length === 0 && !adding && <p className="text-xs text-fg-muted"><UiText>No expiry dates. Add one for anything that goes off (food, oil).</UiText></p>}
      {lots.length > 0 && (
        <ul className="ui-inset divide-y divide-line-subtle overflow-hidden">
          {lots.map((l) => (
            <li key={l.id} className={cn("flex items-center gap-3 px-3 py-2 text-sm", l.left > 0 && l.daysLeft <= 30 && "bg-warning-soft/60")}>
              <span className="min-w-0 flex-1">
                <span className="block text-fg">Expires {formatBookDate(l.expiresOn)}{l.left > 0 && l.daysLeft <= 30 ? <span className="text-warning-fg"> · {l.daysLeft < 0 ? "expired" : `in ${num(l.daysLeft)} days`}</span> : null}</span>
                <span className="block text-xs text-fg-muted">{num(l.left)} of {num(l.quantity)} left · came in {formatBookDate(l.receivedOn)}</span>
              </span>
              {canAdjust && (
                <button type="button" aria-label={`Remove the lot expiring ${l.expiresOn}`} onClick={() => remove.mutate(l.id)} className="grid h-9 w-9 place-items-center rounded-lg text-fg-subtle hover:bg-accent/[0.05] hover:text-fg"><Trash2 className="h-4 w-4" /></button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <form className="grid grid-cols-[6rem_minmax(0,1fr)_auto] items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (Number(qty) > 0 && expires) add.mutate(); }}>
          <label className="text-xs text-fg-muted"><UiText>Pieces</UiText><Input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} className="mt-1" /></label>
          <label className="text-xs text-fg-muted"><UiText>Expires on</UiText><Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} className="mt-1" /></label>
          <Button type="submit" size="sm" loading={add.isPending} disabled={!(Number(qty) > 0 && expires)}>Add</Button>
        </form>
      )}
      {lots.length > 0 && <p className="text-xs text-fg-muted"><UiText>What is left assumes the earliest-expiring were sold first.</UiText></p>}
    </section>
  );
}

/** A new batch of this product (or a new colour of it): pieces split by what each size sells across the family. */
export function SizePlan({ item }: { item: StockListItem }) {
  const [text, setText] = useState("20");
  const pieces = /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : 0;
  const q = useQuery({ queryKey: planKeys.sizeCurve(item.productId, pieces), queryFn: () => getSizeCurve(item.productId, pieces), enabled: pieces > 0, placeholderData: (p) => p });
  const sizes = q.data?.sizes ?? [];
  if (q.data && sizes.length < 2) return null;
  return (
    <section aria-labelledby={`sizes-${item.variantId}`} className="space-y-2" data-testid="stock-item-size-plan">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`sizes-${item.variantId}`} className="ui-subheading"><UiText>Plan a batch by size</UiText></h3>
        <label className="flex items-center gap-2 text-xs text-fg-muted">
          <UiText>Pieces</UiText> <Input inputMode="numeric" value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, ""))} className="h-9 w-20 text-center tabular-nums" />
        </label>
      </div>
      {sizes.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))] gap-1.5">
          {sizes.map((s) => (
            <div key={s.size} className="rounded-xl bg-accent/[0.04] px-2 py-2 text-center">
              <p className="text-xs text-fg-muted">{s.size}</p>
              <p className="text-lg font-semibold tabular-nums text-fg">{num(s.pieces)}</p>
              <p className="text-xs tabular-nums text-fg-subtle">{Math.round(s.share * 100)}% sold</p>
            </div>
          ))}
        </div>
      )}
      {q.data && <p className="text-xs text-fg-muted">Split by what “{q.data.family}” sold by size in the last 8 weeks{sizes.every((s) => s.sold === 0) ? " — no sales yet, so evenly" : ""}. Use it for a new colour too.</p>}
    </section>
  );
}
