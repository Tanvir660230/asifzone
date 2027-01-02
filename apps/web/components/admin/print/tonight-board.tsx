"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Clock, PackageCheck, PackagePlus, Printer, RotateCw, ScanLine, Truck } from "lucide-react";
import type { TonightOrder, TonightResponse } from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import * as warehouseApi from "@/lib/api/warehouse";
import { formatCount, formatStoreDateTime } from "@/lib/format";
import { pieceName } from "@/lib/print-readiness";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/**
 * Tonight (docs/WAREHOUSE_OPERATIONS.md §3.6): the evening's packing as four steps in the order they happen — goods in,
 * print, pack, hand over — plus the orders waiting for a piece. Nothing here is required: the Orders list → Print labels
 * way works as before; this only saves the picking. The step to do next carries the one black button; the others stay quiet. Every button opens the page that already does the job.
 */
export function TonightBoard() {
  const router = useRouter();
  const q = useQuery({ queryKey: ["warehouse-tonight"], queryFn: ({ signal }) => warehouseApi.getTonight({ signal }), refetchInterval: 60_000 });

  function print(orders: TonightOrder[]) {
    sessionStorage.setItem(adminOrdersApi.PRINT_LABEL_ORDER_IDS_KEY, JSON.stringify(orders.map((o) => o.id)));
    router.push("/admin/orders/print-labels");
  }

  if (q.isError) return <ErrorState description="Tonight's work didn't load. The Orders list still works." onRetry={() => void q.refetch()} />;
  if (!q.data) {
    return (
      <Card className="space-y-5 p-4 sm:p-6" aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="h-8 w-8 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-6 w-48" />
            </div>
          </div>
        ))}
      </Card>
    );
  }
  const t = q.data;
  // Stock is often received after the print: an order whose piece the stock doesn't show still prints tonight, flagged
  // to check on the shelf — leaving it out made six booked orders miss the courier on 2026-12-17.
  const noStock = t.waiting.filter((o) => !o.printedAt);
  const toPrint = [...t.toPrint, ...noStock];
  // The same for packing (owner 2026-12-19: the stock is often miscounted while the piece is on the shelf): a printed
  // label whose piece the stock doesn't show is still one to pack — flagged, never left out of the count.
  const packNoStock = t.waiting.filter((o) => o.printedAt);
  const toPack = [...t.printedToPack, ...packNoStock];
  const unbooked = toPrint.filter((o) => !o.booked).length;
  // The next thing to do: print before pack before hand over. Goods in never blocks it (it can come after the print).
  const next = toPrint.length > 0 ? 2 : toPack.length > 0 ? 3 : t.toHandOver > 0 ? 4 : null;
  const goodsInTonight = t.lastStockIn ? new Date(t.lastStockIn.at) >= new Date(t.since) : false;

  return (
    <div className="space-y-6 max-sm:space-y-4">
      <Card className="divide-y divide-line-subtle overflow-hidden p-0">
        <Step
          n={1}
          done={goodsInTonight}
          label="Goods in"
          action={
            <Link href="/admin/stock" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <PackagePlus size={14} aria-hidden="true" /> <UiText>Receive</UiText>
              <span className="sr-only"> <UiText>goods</UiText></span>
            </Link>
          }
        >
          <p className="text-fg">
            {t.lastStockIn ? (
              <>
                <UiText>Last received</UiText> <span className="tabular-nums">{formatStoreDateTime(t.lastStockIn.at)}</span>
                <span className="text-fg-muted"> · {formatCount(t.lastStockIn.pieces)} pcs</span>
              </>
            ) : (
              <span className="text-fg-muted"><UiText>No goods received yet</UiText></span>
            )}
          </p>
          {!goodsInTonight && t.waiting.length > 0 && (
            <p className="mt-1 text-sm text-fg-muted"><UiText>Goods came today? Receive them — before or after the print, both work.</UiText></p>
          )}
        </Step>

        <Step
          n={2}
          done={toPrint.length === 0}
          current={next === 2}
          label="Print"
          action={
            toPrint.length > 0 && (
              <Button className="max-sm:h-12 max-sm:w-full" onClick={() => print(toPrint)} data-testid="tonight-print">
                <Printer size={16} aria-hidden="true" /> Print {toPrint.length} label{toPrint.length === 1 ? "" : "s"}
              </Button>
            )
          }
        >
          {toPrint.length === 0 ? (
            <p className="text-fg-muted"><UiText>Nothing new to print</UiText></p>
          ) : (
            <>
              <p className="text-fg">
                <Big n={toPrint.length} /> <span className="text-fg-muted">label{toPrint.length === 1 ? "" : "s"} to print</span>
              </p>
              {noStock.length > 0 && (
                <p className="mt-1 text-sm text-warning-fg" data-testid="tonight-no-stock">
                  {noStock.length} need{noStock.length === 1 ? "s a piece" : " pieces"} the stock doesn&apos;t show — check the shelf while packing.
                </p>
              )}
              {unbooked > 0 && (
                <p className="mt-1 text-sm text-warning-fg">
                  {unbooked} not booked with the courier yet — their label has no parcel number.{" "}
                  <Link href="/admin/orders?queue=readyToBook" className="font-medium underline">
                    <UiText>Book them</UiText>
                  </Link>
                </p>
              )}
              <OrderList orders={toPrint} label="See the orders" />
            </>
          )}
        </Step>

        <Step
          n={3}
          done={toPack.length === 0 && toPrint.length === 0}
          current={next === 3}
          label="Pack"
          action={
            <Link href="/admin/orders?queue=toPack" className={next === 3 ? cn(buttonVariants({ variant: "primary" }), "max-sm:h-12 max-sm:w-full") : buttonVariants({ variant: "outline", size: "sm" })}>
              <ScanLine size={next === 3 ? 16 : 14} aria-hidden="true" /> <UiText>Pack scan</UiText>
            </Link>
          }
        >
          <p className="text-fg">
            <Big n={t.packedTonight} /> <span className="text-fg-muted"><UiText>packed tonight</UiText></span>
          </p>
          {toPack.length > 0 && (
            <>
              <p className="mt-1 text-sm text-fg">
                <span className="font-medium">{toPack.length}</span> label{toPack.length === 1 ? " was" : "s were"} printed earlier and{" "}
                {toPack.length === 1 ? "is" : "are"} still to pack — find {toPack.length === 1 ? "it" : "them"}, or print again.
              </p>
              {packNoStock.length > 0 && (
                <p className="mt-1 text-sm text-warning-fg" data-testid="tonight-pack-no-stock">
                  {packNoStock.length} need{packNoStock.length === 1 ? "s a piece" : " pieces"} the stock doesn&apos;t show — check the shelf. Packed anyway? The
                  item goes on today&apos;s count.
                </p>
              )}
              <OrderList orders={toPack} label="Labels to find" showPrinted open={next === 3} />
              <Button variant="outline" size="sm" className="mt-3" onClick={() => print(toPack)}>
                <RotateCw size={14} aria-hidden="true" /> Print again
              </Button>
            </>
          )}
        </Step>

        <Step
          n={4}
          done={t.toHandOver === 0}
          current={next === 4}
          label="Hand over"
          action={
            t.toHandOver > 0 && (
              <Link href="/admin/orders?queue=handoverPending" className={next === 4 ? cn(buttonVariants({ variant: "primary" }), "max-sm:h-12 max-sm:w-full") : buttonVariants({ variant: "outline", size: "sm" })}>
                <Truck size={next === 4 ? 16 : 14} aria-hidden="true" /> <UiText>Hand over</UiText>
              </Link>
            )
          }
        >
          <p className="text-fg">
            <Big n={t.toHandOver} /> <span className="text-fg-muted"><UiText>packed, not given to the courier</UiText></span>
          </p>
          {t.handedOverTonight > 0 && <p className="mt-1 text-sm text-fg-muted">{formatCount(t.handedOverTonight)} given to the courier tonight</p>}
        </Step>
      </Card>

      <Waiting t={t} />
    </div>
  );
}

/** One step. Its button sits at the right; on a phone the step to do next has it full width under the text. */
function Step({ n, done, current = false, label, action, children }: { n: number; done: boolean; current?: boolean; label: string; action?: ReactNode; children: ReactNode }) {
  const t = useUiWords();
  return (
    <section
      aria-label={label}
      aria-current={current ? "step" : undefined}
      className={cn("flex items-start gap-x-3 gap-y-3 px-4 py-3.5 sm:gap-x-4 sm:px-6 sm:py-4", current && "bg-accent/[0.03] max-sm:flex-wrap")}
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-medium tabular-nums",
          done ? "bg-success-100 text-success-fg" : current ? "bg-accent text-accent-fg" : "bg-accent/[0.06] text-fg",
        )}
        aria-hidden="true"
      >
        {done ? <Check size={15} /> : n}
      </span>
      <div className={cn("min-w-0 flex-1", current && "max-sm:basis-[calc(100%-2.75rem)]")}>
        <p className={cn("text-xs font-medium", current ? "text-fg" : "text-fg-subtle")}>{current ? t("{step} · do this next").replace("{step}", t(label)) : t(label)}</p>
        <div className="mt-0.5">{children}</div>
      </div>
      {action && <div className={cn("shrink-0", current && "max-sm:w-full")}>{action}</div>}
    </section>
  );
}

function Big({ n }: { n: number }) {
  return <span className="font-display text-2xl tabular-nums tracking-tight">{formatCount(n)}</span>;
}

function itemsLine(o: TonightOrder): string {
  return o.items.map((i) => `${i.product} — ${pieceName(i) || "—"}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ");
}

function OrderList({ orders, label, showPrinted, open }: { orders: TonightOrder[]; label: string; showPrinted?: boolean; open?: boolean }) {
  const [shown, setShown] = useState(20);
  return (
    <details className="group mt-2" open={open}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-fg-muted [&::-webkit-details-marker]:hidden">
        <ChevronDown size={15} className="transition-transform group-open:rotate-180" aria-hidden="true" />
        <UiText>{label}</UiText> ({orders.length})
      </summary>
      <ul className="ui-inset divide-y divide-line-subtle">
        {orders.slice(0, shown).map((o) => (
          <li key={o.id} className="px-3 py-2 text-sm">
            <div className="flex items-baseline gap-2">
              <Link href={`/admin/orders/${o.id}`} className="font-medium tabular-nums text-fg hover:underline">
                {o.orderNumber}
              </Link>
              <span className="min-w-0 flex-1 truncate text-fg-muted">{o.customerName}</span>
              {showPrinted && o.printedAt && <span className="shrink-0 text-xs text-fg-subtle">printed {formatStoreDateTime(o.printedAt)}</span>}
            </div>
            <p className="text-xs text-fg-muted">{itemsLine(o)}</p>
          </li>
        ))}
      </ul>
      {orders.length > shown && (
        <button type="button" className="mt-1 min-h-11 text-sm font-medium text-fg-muted hover:underline" onClick={() => setShown((n) => n + 50)}>
          Show {Math.min(50, orders.length - shown)} more
        </button>
      )}
    </details>
  );
}

function Waiting({ t }: { t: TonightResponse }) {
  if (t.waiting.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <PackageCheck size={16} className="text-success-fg" aria-hidden="true" /> <UiText>Every piece is in stock.</UiText>
      </p>
    );
  }
  const printed = t.waiting.filter((o) => o.printedAt).length;
  return (
    <section aria-labelledby="waiting-title" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="waiting-title" className="ui-heading flex items-center gap-2">
          <Clock size={17} className="text-warning-fg" aria-hidden="true" /> <UiText>Not in stock yet</UiText>
        </h2>
        <p className="text-sm text-fg-subtle">
          {t.waiting.length} order{t.waiting.length === 1 ? "" : "s"}
          {printed > 0 && ` · ${printed} label${printed === 1 ? "" : "s"} printed`}
        </p>
      </div>
      <Card className="p-0">
        <p className="border-b border-line-subtle px-4 py-2 text-xs font-medium text-fg-subtle sm:px-6"><UiText>Pieces to find</UiText></p>
        <ul className="divide-y divide-line-subtle">
          {t.shortages.map((s) => (
            <li key={s.variantId} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2 text-sm sm:px-6">
              <span className="min-w-0 flex-1 basis-48">
                <span className="text-fg">{s.product}</span>
                {pieceName(s) && <span className="text-fg-muted"> — {pieceName(s)}</span>}
              </span>
              <span className="font-medium tabular-nums text-fg">{s.short} short</span>
              <span className="text-xs tabular-nums text-fg-subtle">
                {s.orders} order{s.orders === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ul>
        <div className="border-t border-line-subtle px-4 pb-2 sm:px-6">
          <OrderList orders={t.waiting} label="The orders" showPrinted />
        </div>
      </Card>
      <p className="text-xs text-fg-subtle"><UiText>They print and pack with the rest — find these pieces on the shelf. A piece packed that the stock didn&apos;t show goes on today&apos;s count, so the stock gets put right.</UiText></p>
    </section>
  );
}
