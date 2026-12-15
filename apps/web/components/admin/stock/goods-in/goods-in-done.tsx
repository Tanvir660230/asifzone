"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Tag } from "lucide-react";
import type { GoodsInOutcome } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { PRODUCT_LABEL_SELECTION_KEY } from "@/lib/api/warehouse";
import { formatPriceWhole, formatStoreDateTime } from "@/lib/format";

/** The good pieces of a finished goods in, one sticker each — for the product-labels page. */
export function stickersOf(outcome: GoodsInOutcome) {
  return outcome.lines.filter((l) => l.good > 0).map((l) => ({ variantId: l.variantId, quantity: l.good }));
}

/**
 * A finished goods in: what went into stock, what was short or extra against the list, damaged pieces to give back,
 * the bill — and one button that opens the sticker page with exactly these pieces.
 */
export function GoodsInDone({ outcome, reference }: { outcome: GoodsInOutcome; reference: string | null }) {
  const router = useRouter();
  const short = outcome.lines.filter((l) => l.ordered !== null && l.good < l.ordered);
  const extra = outcome.lines.filter((l) => (l.ordered === null ? l.good > 0 : l.good > l.ordered));
  const damaged = outcome.lines.filter((l) => l.damaged > 0);
  const printStickers = () => {
    sessionStorage.setItem(PRODUCT_LABEL_SELECTION_KEY, JSON.stringify(stickersOf(outcome)));
    router.push("/admin/orders/product-labels");
  };

  return (
    <section className="mb-3 space-y-3 rounded-2xl border border-line-subtle bg-surface px-4 py-4" aria-labelledby="goods-in-done-title" data-testid="goods-in-outcome">
      <div className="flex items-start gap-3">
        <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-success-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 id="goods-in-done-title" className="text-base font-semibold text-fg">
            {outcome.pieces} pcs are in stock
          </h2>
          <p className="text-sm text-fg-muted">
            From {outcome.supplierName}
            {reference ? ` · memo ${reference}` : ""} · {formatStoreDateTime(outcome.doneAt)}
            {outcome.doneBy ? ` · ${outcome.doneBy}` : ""}
          </p>
        </div>
      </div>

      <Button className="w-full sm:w-auto" onClick={printStickers} disabled={outcome.pieces === 0} data-testid="goods-in-stickers">
        <Tag size={16} aria-hidden="true" /> Print {outcome.pieces} sticker{outcome.pieces === 1 ? "" : "s"}
      </Button>

      <dl className="space-y-1.5 text-sm">
        {outcome.invoiceNumber && (
          <Line label="Bill">
            <Link href="/admin/finance/supplier-invoices" className="font-medium text-accent underline-offset-2 hover:underline">
              {outcome.invoiceNumber}
            </Link>
            {outcome.value !== null ? ` · ${formatPriceWhole(outcome.value)} to pay` : ""}
          </Line>
        )}
        {outcome.receiptNumber && <Line label="Receipt">{outcome.receiptNumber}</Line>}
        {!outcome.invoiceNumber && <Line label="Bill">Not made — make it from Money › Bills when the memo comes.</Line>}
      </dl>

      {(short.length > 0 || extra.length > 0 || damaged.length > 0) && (
        <ul className="divide-y divide-line-subtle overflow-hidden rounded-xl border border-line-subtle text-sm">
          {short.map((l) => (
            <li key={`s-${l.variantId}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2">
              <span className="min-w-0 flex-1 basis-40 text-fg">{l.name}</span>
              <span className="shrink-0 font-medium text-danger-600">
                {l.ordered! - l.good} short · {l.good} of {l.ordered}
              </span>
            </li>
          ))}
          {extra.map((l) => (
            <li key={`e-${l.variantId}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2">
              <span className="min-w-0 flex-1 basis-40 text-fg">{l.name}</span>
              <span className="shrink-0 font-medium text-info-800">{l.ordered === null ? `${l.good} not asked` : `${l.good - l.ordered} extra`}</span>
            </li>
          ))}
          {damaged.map((l) => (
            <li key={`d-${l.variantId}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2">
              <span className="min-w-0 flex-1 basis-40 text-fg">{l.name}</span>
              <span className="shrink-0 font-medium text-warning-700">{l.damaged} damaged · give back</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-16 shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-fg">{children}</dd>
    </div>
  );
}
