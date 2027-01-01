"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, ImageOff, MapPin, ZoomIn } from "lucide-react";
import type { CallerCard, CallerItemLine, CallerOrderSummary } from "@clothing-brand/shared";
import { Thumbnail } from "@/components/admin/thumbnail";
import { buttonVariants } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatPriceWhole } from "@/lib/format";
import { resolveImageUrl } from "@/lib/image-url";
import { cn } from "@/lib/utils";

/**
 * What a call is about, made to be read out (2026-12-28, the owner: "on a call I need the product they chose with its
 * picture, a little bigger, and the address in large letters — nothing extra"): each product with its picture (tap to
 * see it large), the amount, and where it goes. The same block for an order and for an incomplete order.
 */

const SHOWN = 4;

/** "M · Black", or nothing for a product with no size or colour. */
const variantText = (l: CallerItemLine) => [l.size, l.color].filter(Boolean).join(" · ");

function ItemRow({ line, onZoom }: { line: CallerItemLine; onZoom: () => void }) {
  const variant = variantText(line);
  const [broken, setBroken] = useState(false);
  const picture = line.imageUrl && !broken;
  return (
    <li className="flex items-center gap-3">
      <button
        type="button"
        onClick={onZoom}
        disabled={!picture}
        aria-label={`See ${line.name} larger`}
        className="group relative h-[4.5rem] w-[4.5rem] shrink-0 overflow-hidden rounded-lg bg-surface-muted ring-1 ring-inset ring-line-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        data-testid="call-item-picture"
      >
        {picture ? (
          <>
            <Thumbnail src={line.imageUrl!} className="h-full w-full object-cover" onFallbackFailed={() => setBroken(true)} />
            <span className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-surface/90 text-fg-muted opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true">
              <ZoomIn size={12} />
            </span>
          </>
        ) : (
          <span className="flex h-full w-full items-center justify-center text-fg-subtle" aria-hidden="true">
            <ImageOff size={18} />
          </span>
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="break-words text-base font-semibold leading-snug text-fg">{line.name}</p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-sm text-fg-muted">
          {variant && <span className="font-medium text-fg">{variant}</span>}
          <span className={cn("tabular-nums", line.quantity > 1 && "font-semibold text-fg")}>× {line.quantity}</span>
          {line.price !== null && <span className="tabular-nums">{formatPriceWhole(line.price)} each</span>}
        </p>
      </div>
    </li>
  );
}

/** The products, each with its picture; a tap on a picture opens it large. */
export function CallItems({ lines }: { lines: CallerItemLine[] }) {
  const [zoom, setZoom] = useState<CallerItemLine | null>(null);
  const more = lines.length - SHOWN;
  if (lines.length === 0) return <p className="text-sm text-fg-muted">Nothing in the bag.</p>;
  return (
    <>
      <ul className="space-y-2.5" data-testid="call-items">
        {lines.slice(0, SHOWN).map((line, i) => (
          <ItemRow key={i} line={line} onZoom={() => setZoom(line)} />
        ))}
      </ul>
      {more > 0 && <p className="mt-2 text-sm text-fg-muted">and {more} more</p>}
      <Modal open={zoom !== null} onClose={() => setZoom(null)} title={zoom?.name ?? ""} description={zoom ? variantText(zoom) || undefined : undefined} widthClassName="max-w-xl">
        {zoom?.imageUrl && (
          <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-surface-muted">
            <Image src={resolveImageUrl(zoom.imageUrl)} alt={zoom.name} fill sizes="(max-width: 640px) 100vw, 576px" className="object-contain" />
          </div>
        )}
      </Modal>
    </>
  );
}

/** Where it goes, in letters large enough to read back. Missing parts are named, so staff ask for them. */
export function CallAddress({ address }: { address: { line: string | null; area: string | null; district: string | null } }) {
  const place = [address.area, address.district].filter(Boolean).join(", ");
  const missing = [!address.line && "house and road", !address.area && "area", !address.district && "district"].filter(Boolean) as string[];
  return (
    <div className="flex gap-2" data-testid="call-address">
      <MapPin size={16} className="mt-1 shrink-0 text-fg-subtle" aria-hidden="true" />
      <div className="min-w-0">
        {address.line || place ? (
          <>
            {address.line && <p className="break-words text-lg font-medium leading-snug text-fg">{address.line}</p>}
            {place && <p className={cn("break-words text-fg", address.line ? "mt-0.5 text-base" : "text-lg font-medium leading-snug")}>{place}</p>}
          </>
        ) : (
          <p className="text-base font-medium text-fg">No address yet</p>
        )}
        {missing.length > 0 && <p className="mt-1 text-sm text-warning-fg">Ask for the {missing.join(", ")}.</p>}
      </div>
    </div>
  );
}

const frame = "mt-3 shrink-0 space-y-3 rounded-xl bg-accent/[0.04] p-3";
const rule = "border-t border-line-subtle pt-3";

/** The order a call is about: products, the amount to pay, the address, and a link to the order. */
export function CallOrderView({ order }: { order: CallerOrderSummary }) {
  return (
    <section className={frame} aria-label={`Order ${order.orderNumber}`} data-testid="call-about">
      <CallItems lines={order.lines} />
      <div className={cn(rule, "flex flex-wrap items-baseline gap-x-2 gap-y-1")}>
        <span className="text-xl font-semibold tabular-nums tracking-tight text-fg">{formatPriceWhole(order.total)}</span>
        <span className="text-sm text-fg-muted">{order.paymentMethod === "COD" ? "cash on delivery" : "paid online"}</span>
      </div>
      <div className={rule}>
        <CallAddress address={order.address} />
      </div>
      <div className={cn(rule, "flex flex-wrap items-center justify-between gap-2")}>
        <span className="flex min-w-0 items-center gap-2 text-xs text-fg-muted">
          <span className="tabular-nums">{order.orderNumber}</span>
          <StatusBadge domain="order" value={order.status} short />
        </span>
        <Link href={`/admin/orders/${order.id}`} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-accent underline-offset-2 hover:underline">
          Open order <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

/** An incomplete order on the line: what they left in the bag and as much of the address as they typed, with the one
 * action that matters — take the order. */
export function CallLeadView({ lead }: { lead: NonNullable<CallerCard["lead"]> }) {
  return (
    <section className={frame} aria-label="Incomplete order" data-testid="call-lead">
      <p className="text-caption font-medium text-fg-muted">Left in the bag{lead.name ? ` · ${lead.name}` : ""}</p>
      <CallItems lines={lead.items} />
      <div className={cn(rule, "flex flex-wrap items-baseline gap-x-2 gap-y-1")}>
        <span className="text-xl font-semibold tabular-nums tracking-tight text-fg">{formatPriceWhole(lead.value)}</span>
        <span className="text-sm text-fg-muted">for the bag</span>
      </div>
      <div className={rule}>
        <CallAddress address={lead.address} />
      </div>
      <Link
        href={`/admin/orders/new?lead=${lead.id}`}
        className={cn(buttonVariants({ variant: "primary" }), "h-11 w-full rounded-full")}
        data-testid="call-lead-finish"
      >
        Take this order <ArrowUpRight size={15} aria-hidden="true" />
      </Link>
    </section>
  );
}
