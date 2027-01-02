"use client";

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CountSessionLineView, CountSessionView, GoodsInOutcome } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import * as goodsInApi from "@/lib/api/goods-in";
import { countKeys } from "@/lib/api/stock-count";
import { formatPriceWhole, storeCurrencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import { variantWords, type LineFigures } from "../count/count-product-card";
import { UiText } from "@/components/ui/ui-text";

/**
 * Check a goods in before Done: per product, every size with how many were asked for, came good and came damaged, and
 * the price per piece (one box for the product; sizes priced differently get their own). Any number can still change here.
 * Done puts the good pieces into stock and, when ticked, makes the supplier's bill to pay later.
 */
export function GoodsInReview({
  session,
  figures,
  pending,
  onClose,
  onDone,
}: {
  session: CountSessionView;
  figures: Map<string, LineFigures>;
  pending: number;
  onClose: () => void;
  onDone: (outcome: GoodsInOutcome) => void;
}) {
  const qc = useQueryClient();
  const info = session.goodsIn!;
  const [bill, setBill] = useState(info.canBill);
  const [confirming, setConfirming] = useState(false);
  const [missingPrice, setMissingPrice] = useState<Set<string>>(new Set());
  // what was typed here, shown at once while it saves
  const [typedPrice, setTypedPrice] = useState<Map<string, string>>(new Map());
  const [typedAsked, setTypedAsked] = useState<Map<string, string>>(new Map());

  const rows = session.linesView.map((l) => {
    const f = figures.get(l.variantId) ?? { good: l.good, damaged: l.damaged, counted: l.counted };
    const good = f.counted ? f.good : 0;
    const damaged = f.counted ? f.damaged : 0;
    const askedText = typedAsked.get(l.variantId);
    const asked = askedText !== undefined ? (askedText === "" ? null : Number(askedText)) : l.ordered;
    const priceText = typedPrice.get(l.variantId);
    const price = priceText !== undefined ? (priceText === "" ? null : Number(priceText)) : l.price;
    return { l, good, damaged, counted: f.counted, asked, price };
  });
  type Row = (typeof rows)[number];
  const products = useMemo(() => {
    const by = new Map<string, Row[]>();
    for (const r of rows) if (r.counted || r.asked !== null) by.set(r.l.productId, [...(by.get(r.l.productId) ?? []), r]);
    return [...by.values()];
  }, [rows]);

  const came = rows.filter((r) => r.good + r.damaged > 0);
  const pieces = came.reduce((s, r) => s + r.good, 0);
  const damaged = came.reduce((s, r) => s + r.damaged, 0);
  const askedTotal = rows.reduce((s, r) => s + (r.asked ?? 0), 0);
  const short = rows.reduce((s, r) => s + (r.asked !== null && r.good < r.asked ? r.asked - r.good : 0), 0);
  const extra = rows.reduce((s, r) => s + (r.asked !== null ? Math.max(0, r.good - r.asked) : r.good), 0);
  const askedNotCounted = rows.filter((r) => r.asked !== null && !r.counted).length;
  const needsPrice = (r: Row) => (info.costingLive ? r.good + r.damaged > 0 : bill && r.good > 0) && !(r.price !== null && r.price > 0);
  const unpriced = came.filter(needsPrice);
  const value = came.reduce((s, r) => s + (r.price ?? 0) * r.good, 0);

  const save = useMutation({
    mutationFn: (lines: Array<{ variantId: string; ordered?: number | null; price?: number | null }>) => goodsInApi.setGoodsInLines(session.id, { lines }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: countKeys.one(session.id) }),
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't save")),
  });
  const savePrice = (lines: Row[], text: string) => {
    const v = text.trim() === "" ? null : Number(text);
    if (v !== null && (!Number.isFinite(v) || v < 0)) return;
    setMissingPrice((m) => new Set([...m].filter((id) => !lines.some((r) => r.l.variantId === id))));
    save.mutate(lines.map((r) => ({ variantId: r.l.variantId, price: v })));
  };

  const finish = useMutation({
    mutationFn: () => goodsInApi.finishGoodsIn(session.id, { bill: info.canBill && bill }),
    onSuccess: (outcome) => {
      toast.success(`${outcome.pieces} pcs are in stock${outcome.invoiceNumber ? ` · bill ${outcome.invoiceNumber}` : ""}`);
      onDone(outcome);
    },
    onError: (err) => {
      const details = err instanceof ApiError ? (err.details as { code?: string; variantIds?: string[] } | undefined) : undefined;
      if (details?.code === "GOODS_IN_PRICE" && details.variantIds) setMissingPrice(new Set(details.variantIds));
      toast.error(getErrorMessage(err, "Couldn't finish"));
      setConfirming(false);
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Check what came"
      description={`${info.supplierName}${info.reference ? ` · memo ${info.reference}` : ""}`}
      widthClassName="max-w-xl"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Keep counting
          </Button>
          {confirming ? (
            <Button loading={finish.isPending} onClick={() => finish.mutate()} disabled={pending > 0 || save.isPending} data-testid="goods-in-confirm">
              {pending > 0 ? `Saving ${pending} taps…` : `Yes, ${pieces} pcs into stock`}
            </Button>
          ) : (
            <Button onClick={() => setConfirming(true)} disabled={pieces === 0 || unpriced.length > 0 || !info.canFinish} data-testid="goods-in-done">
              {unpriced.length ? `${unpriced.length} price${unpriced.length === 1 ? "" : "s"} to give` : "Done"}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tile label="Came good" value={pieces} />
          {askedTotal > 0 && <Tile label="Asked for" value={askedTotal} />}
          {short > 0 && <Tile label="Short" value={short} tone="danger" />}
          {extra > 0 && <Tile label={askedTotal > 0 ? "Extra" : "Not asked"} value={extra} tone="info" />}
          {damaged > 0 && <Tile label="Damaged" value={damaged} tone="warning" />}
        </dl>
        {askedNotCounted > 0 && (
          <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-fg">
            {askedNotCounted} size{askedNotCounted === 1 ? " that was" : "s that were"} asked for {askedNotCounted === 1 ? "isn't" : "aren't"} counted — {askedNotCounted === 1 ? "it counts" : "they count"} as none came.
          </p>
        )}
        {damaged > 0 && <p className="text-xs text-fg-muted"><UiText>Damaged pieces don&apos;t go into stock and aren&apos;t billed — give them back to the supplier.</UiText></p>}

        {products.length === 0 ? (
          <p className="text-sm text-fg-muted"><UiText>Nothing counted yet.</UiText></p>
        ) : (
          <ul className="space-y-3">
            {products.map((ls) => {
              const prices = new Set(ls.map((r) => r.price));
              const one = prices.size === 1;
              const missing = ls.some((r) => missingPrice.has(r.l.variantId) || (confirming && needsPrice(r)));
              return (
                <li key={ls[0]!.l.productId} className={cn("rounded-2xl border px-3.5 py-3", missing ? "border-warning-line bg-warning-soft/50" : "border-line-subtle")}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className="min-w-0 flex-1 basis-40 truncate text-sm font-semibold text-fg">{ls[0]!.l.productName}</p>
                    {one && (
                      <PriceBox
                        label={`Price per piece, ${ls[0]!.l.productName}`}
                        value={typedPrice.get(ls[0]!.l.variantId) ?? (ls[0]!.price === null ? "" : String(ls[0]!.price))}
                        onChange={(t) => setTypedPrice((m) => new Map([...m, ...ls.map((r) => [r.l.variantId, t] as const)]))}
                        onCommit={(t) => savePrice(ls, t)}
                      />
                    )}
                  </div>
                  <div className="mt-2 text-sm">
                    <div className="grid grid-cols-[1fr_3.5rem_3rem_auto] items-center gap-x-2 pb-1 text-xs text-fg-muted" aria-hidden="true">
                      <span><UiText>Size</UiText></span>
                      <span className="text-right"><UiText>Asked</UiText></span>
                      <span className="text-right"><UiText>Came</UiText></span>
                      <span className="min-w-[1px] text-right">{one ? "" : "Price"}</span>
                    </div>
                    <ul>
                      {ls.map((r) => {
                        const diff = r.asked !== null ? r.good - r.asked : null;
                        return (
                          <li key={r.l.variantId} className="grid grid-cols-[1fr_3.5rem_3rem_auto] items-center gap-x-2 border-t border-line-subtle py-1">
                            <span className="min-w-0">
                              <span className="text-fg">{variantWords(r.l)}</span>
                              {r.damaged > 0 && <span className="ml-1.5 text-xs text-warning-fg">+{r.damaged} damaged</span>}
                              {diff !== null && diff !== 0 && <span className={cn("ml-1.5 text-xs font-medium", diff < 0 ? "text-danger-fg" : "text-info-fg")}>{diff > 0 ? `+${diff}` : diff}</span>}
                              {r.asked === null && r.good > 0 && <span className="ml-1.5 text-xs text-fg-muted"><UiText>not asked</UiText></span>}
                            </span>
                            <AskedBox line={r.l} value={typedAsked.get(r.l.variantId) ?? (r.asked === null ? "" : String(r.asked))} onChange={(t) => setTypedAsked((m) => new Map(m).set(r.l.variantId, t))} onCommit={(t) => save.mutate([{ variantId: r.l.variantId, ordered: t.trim() === "" ? null : Number(t) }])} />
                            <span className="text-right font-semibold tabular-nums text-fg" aria-label={`Came ${r.good}`}>{r.good}</span>
                            <span className="text-right">
                              {!one && (
                                <PriceBox
                                  label={`Price per piece, ${r.l.productName} ${variantWords(r.l)}`}
                                  value={typedPrice.get(r.l.variantId) ?? (r.price === null ? "" : String(r.price))}
                                  onChange={(t) => setTypedPrice((m) => new Map(m).set(r.l.variantId, t))}
                                  onCommit={(t) => savePrice([r], t)}
                                  small
                                />
                              )}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {info.canBill ? (
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl bg-accent/[0.03] px-3 py-2.5">
            <Checkbox checked={bill} onChange={(e) => setBill(e.target.checked)} className="mt-0.5" />
            <span className="text-sm">
              <span className="block font-medium text-fg">Make {info.supplierName}&apos;s bill now</span>
              <span className="block text-fg-muted">{value > 0 ? `${formatPriceWhole(value)} to pay later, from Money › Payables.` : "To pay later, from Money › Payables."} Damaged pieces aren&apos;t billed.</span>
            </span>
          </label>
        ) : (
          <p className="text-xs text-fg-muted"><UiText>The owner makes the supplier&apos;s bill.</UiText></p>
        )}
        {!info.canFinish && <p className="text-sm text-fg-muted"><UiText>Someone who receives goods presses Done — your count is saved.</UiText></p>}
        {confirming && (
          <p className="rounded-xl bg-accent/[0.04] px-3 py-2 text-sm text-fg">
            {pieces} pcs go into stock now{info.canBill && bill ? ` and the bill of ${formatPriceWhole(value)} is made` : ""}. Orders waiting for these sizes can be printed after.
          </p>
        )}
      </div>
    </Modal>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: "danger" | "warning" | "info" }) {
  return (
    <div className={cn("rounded-xl px-3 py-2.5", tone === "danger" ? "bg-danger-soft text-danger-fg" : tone === "warning" ? "bg-warning-soft text-warning-fg" : tone === "info" ? "bg-info-soft text-info-fg" : "bg-accent/[0.04] text-fg")}>
      <dt className="text-xs opacity-80"><UiText>{label}</UiText></dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function PriceBox({ label, value, onChange, onCommit, small }: { label: string; value: string; onChange: (t: string) => void; onCommit: (t: string) => void; small?: boolean }) {
  return (
    <span className="relative inline-flex items-center">
      <span className="pointer-events-none absolute left-2.5 text-sm text-fg-subtle" aria-hidden="true">
        {storeCurrencySymbol()}
      </span>
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onCommit(e.target.value)}
        aria-label={label}
        placeholder="Price"
        className={cn("pl-6 text-right tabular-nums", small ? "h-9 w-20" : "h-10 w-28")}
      />
    </span>
  );
}

function AskedBox({ line, value, onChange, onCommit }: { line: CountSessionLineView; value: string; onChange: (t: string) => void; onCommit: (t: string) => void }) {
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={0}
      step={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => {
        if (e.target.value !== (line.ordered === null ? "" : String(line.ordered))) onCommit(e.target.value);
      }}
      aria-label={`Asked for, ${line.productName} ${variantWords(line)}`}
      placeholder="–"
      className="h-9 w-14 text-right tabular-nums"
    />
  );
}
