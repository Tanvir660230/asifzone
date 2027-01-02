"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import type { StockGlance } from "@/lib/api/stock-smart";
import { formatPriceWhole, orderStatusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { num } from "./stock-shared";
import { UiText } from "@/components/ui/ui-text";

/**
 * The first thing on the Stock page (owner 2026-12-25: "how many are there, and what is it all worth?"): every piece on
 * the shelf, its worth at cost and at today's prices, how long it lasts — and where the rest of the shop's goods are.
 */
export function StockGlanceCard({ glance, isLoading, isError, onRetry, books, onWorth }: {
  glance: StockGlance | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** Once costing is live the worth is the books' total, materials included. */
  books: { total: number; goods: number; materials: number } | null;
  onWorth: () => void;
}) {
  if (isLoading) return <Skeleton className="h-72 w-full rounded-xl sm:h-60" aria-label="Loading stock totals" />;
  if (isError || !glance) {
    return (
      <p className="ui-card p-4 text-sm text-fg-muted">
        <UiText>The stock totals couldn&apos;t be loaded.</UiText> <button type="button" onClick={onRetry} className="font-medium text-fg underline underline-offset-4"><UiText>Try again</UiText></button>
      </p>
    );
  }
  const { pieces, worth, places, owned, pace } = glance;
  return (
    <div className="overflow-hidden ui-card" data-testid="stock-glance">
      <div className={cn("grid grid-cols-2 gap-x-4 gap-y-5 p-4 sm:p-5", worth ? "lg:grid-cols-[1.35fr_1fr_1fr_1fr]" : "lg:grid-cols-[1.35fr_1fr]")}>
        <div className="col-span-2 lg:col-span-1" data-testid="stock-glance-pieces">
          <p className="text-sm font-medium text-fg-muted"><UiText>In stock now</UiText></p>
          <p className="mt-1.5 text-4xl font-semibold leading-none tracking-tight tabular-nums text-fg">
            {num(pieces.onShelf)} <span className="text-lg font-medium tracking-normal text-fg-muted"><UiText>{pieces.onShelf === 1 ? "piece" : "pieces"}</UiText></span>
          </p>
          <p className="mt-2 text-sm tabular-nums text-fg-muted">
            <UiText>{num(pieces.freeToSell)} free to sell · {num(pieces.forOrders)} kept for orders</UiText>
            {pieces.owed > 0 && <> · <span className="whitespace-nowrap font-medium text-danger-fg"><UiText>{num(pieces.owed)} short</UiText></span></>}
          </p>
        </div>
        {worth && (
          <button type="button" onClick={onWorth} className="-m-2 self-start rounded-lg p-2 text-left transition-colors duration-fast hover:bg-accent/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40" data-testid="stock-glance-worth">
            <Figure
              label="Worth at cost"
              value={formatPriceWhole(books ? books.total : worth.cost)}
              note={books
                ? books.materials > 0 ? `Goods ${formatPriceWhole(books.goods)} · materials ${formatPriceWhole(books.materials)}` : "From the books"
                : worth.piecesWithoutCost > 0 ? `${num(worth.piecesWithoutCost)} pcs have no cost price yet` : "By each product's cost price"}
              warn={!books && worth.piecesWithoutCost > 0}
            />
          </button>
        )}
        {worth && <Figure label="Sells for" value={formatPriceWhole(worth.sells)} note={worth.margin > 0 ? `${formatPriceWhole(worth.margin)} over cost, before ads and delivery` : "At today's prices"} />}
        <div className={worth ? "col-span-2 border-t border-line-subtle pt-4 lg:col-span-1 lg:border-0 lg:pt-0" : "col-span-2 lg:col-span-1"}>
          <Figure
            label="Lasts about"
            value={pace.daysLeft === null ? "—" : pace.daysLeft === 0 ? "Under a day" : `${num(pace.daysLeft)} ${pace.daysLeft === 1 ? "day" : "days"}`}
            note={pace.perDay > 0 ? `Selling ${num(pace.perDay)} a day over 30 days` : "Nothing sold in 30 days"}
          />
        </div>
      </div>
      <Places glance={glance} owned={owned} places={places} />
    </div>
  );
}

function Figure({ label, value, note, warn }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-sm font-medium text-fg-muted"><UiText>{label}</UiText></p>
      <p className="mt-1.5 text-2xl font-semibold leading-none tracking-tight tabular-nums text-fg"><UiText>{value}</UiText></p>
      <p className={cn("mt-2 text-xs tabular-nums", warn ? "text-warning-fg" : "text-fg-muted")}><UiText>{note}</UiText></p>
    </div>
  );
}

/** Every piece the shop owns is in one of four places; the last three lead to their orders. */
function Places({ glance, owned, places }: { glance: StockGlance; owned: StockGlance["owned"]; places: StockGlance["places"] }) {
  const rows: Array<{ key: string; label: string; pieces: number; tone: string; href?: string; cost: number | null }> = [
    { key: "shelf", label: "On the shelf", pieces: glance.pieces.onShelf, tone: "bg-accent", cost: places.shelf.cost },
    { key: "packed", label: orderStatusLabel("PACKED"), pieces: places.packed.pieces, tone: "bg-info-solid", href: "/admin/orders?f.status=PACKED", cost: places.packed.cost },
    { key: "courier", label: "With the courier", pieces: places.courier.pieces, tone: "bg-info-line", href: "/admin/orders?f.status=SHIPPED", cost: places.courier.cost },
    { key: "back", label: "Coming back", pieces: places.comingBack.pieces, tone: "bg-warning-solid", href: "/admin/orders?queue=comingBack", cost: places.comingBack.cost },
  ];
  if (owned.pieces === glance.pieces.onShelf) return null;
  return (
    <div className="border-t border-line-subtle p-4 sm:p-5" data-testid="stock-glance-places">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-medium text-fg"><UiText>Where all your goods are</UiText></h2>
        <p className="text-sm tabular-nums text-fg-muted">
          <span className="font-semibold text-fg">{num(owned.pieces)}</span> <UiText>pieces</UiText>{owned.cost !== null && <> · <UiText>{formatPriceWhole(owned.cost)} at cost</UiText></>}
        </p>
      </div>
      <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {rows.filter((r) => r.pieces > 0).map((r) => <span key={r.key} className={cn("h-full min-w-1", r.tone)} style={{ flexGrow: r.pieces, flexBasis: 0 }} />)}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 lg:grid-cols-4">
        {rows.map((r) => (
          <li key={r.key} data-testid={`stock-place-${r.key}`}>
            <PlaceRow href={r.pieces > 0 ? r.href : undefined}>
              <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", r.tone)} aria-hidden="true" />
              <span className="min-w-0">
                <span className="flex items-center gap-0.5 text-xs text-fg-muted"><UiText>{r.label}</UiText>{r.href && r.pieces > 0 && <ChevronRight className="h-3 w-3" aria-hidden="true" />}</span>
                <span className="block text-base font-semibold tabular-nums text-fg">{num(r.pieces)}</span>
                {r.cost !== null && r.pieces > 0 && <span className="block text-xs tabular-nums text-fg-muted">{formatPriceWhole(r.cost)}</span>}
              </span>
            </PlaceRow>
          </li>
        ))}
      </ul>
      {places.comingBack.late.pieces > 0 && (
        <Link href="/admin/orders?queue=returnOverdue" className="mt-3 flex min-h-11 items-center justify-between gap-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-fg" data-testid="stock-place-late">
          <span className="tabular-nums">
            <b className="font-semibold">{num(places.comingBack.late.pieces)} {places.comingBack.late.pieces === 1 ? "piece" : "pieces"}</b> not back after {num(places.comingBack.late.days)} days{places.comingBack.late.cost !== null && <>, {formatPriceWhole(places.comingBack.late.cost)} at cost</>}. Scan them in, or ask the courier.
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function PlaceRow({ href, children }: { href?: string; children: ReactNode }) {
  const look = "-mx-2 flex min-h-11 gap-2 rounded-lg px-2 py-1.5";
  return href ? <Link href={href} className={cn(look, "transition-colors duration-fast hover:bg-accent/[0.03]")}>{children}</Link> : <div className={look}>{children}</div>;
}
