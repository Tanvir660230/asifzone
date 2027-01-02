"use client";

import Link from "next/link";
import { BadgePercent, Package, ShoppingBag } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { formatVariantLabel, PRE_SHIPMENT_STATUSES, priceAdjustmentBlocker, type Order } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getOrderFillStatus, type OrderFillLine } from "@/lib/api/admin-orders";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { orderLineAmount, type OrderPermissions } from "../order-domain";
import { BlockedHint, DetailSection } from "./detail-section";
import { Thumbnail } from "@/components/admin/thumbnail";
import { MakeLine, useOrderMakeStatus } from "@/components/admin/manufacturing/made-to-order";
import { UiText } from "@/components/ui/ui-text";

function Row({ label, value, tone, strong }: { label: string; value: string; tone?: "success"; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4", strong ? "border-t border-line-subtle pt-2 text-base font-semibold text-fg" : "text-fg-muted", tone === "success" && "text-success-fg")}>
      <dt><UiText>{label}</UiText></dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** A filled-to-order line: its bottles filled and ready to pack, or still to be filled (Stock › Filled). */
function FillBadge({ line }: { line: OrderFillLine }) {
  if (line.status === "READY") return <Badge variant="success" className="mt-1" data-testid="order-item-fill"><UiText>Filled — ready to pack</UiText></Badge>;
  return (
    <Badge variant="warning" className="mt-1" data-testid="order-item-fill">
      <UiText>{line.status === "PARTLY_FILLED" ? `${line.filled} of ${line.units} filled — ${line.toFill} to fill` : `Awaiting filling (${line.toFill})`}</UiText>
    </Badge>
  );
}

/** 3 — what was ordered (snapshots, with returned / restocked units) and the order's totals as the server stored them;
 * the negotiated price adjustment opens PriceAdjustDialog, gated by the shared guard the API also applies. */
export function ItemsSection({ order, perms, onAdjustPrice }: { order: Order; perms: OrderPermissions; onAdjustPrice: () => void }) {
  const adjustment = Number(order.priceAdjustment);
  const blocker = priceAdjustmentBlocker(order, order.payment?.paid ?? 0);
  // Attar bottles filled to order: is each line's bottle filled yet? Only while the parcel is still being made up.
  const onShelf = PRE_SHIPMENT_STATUSES.includes(order.status) && !order.courierConsignmentId;
  const fillQ = useQuery({
    queryKey: ["admin-order-fill-status", order.id, order.updatedAt],
    queryFn: ({ signal }) => getOrderFillStatus(order.id, { signal }),
    enabled: onShelf,
    staleTime: 30_000,
  });
  const fillOf = new Map((fillQ.data?.lines ?? []).map((l) => [l.orderItemId, l]));
  // Clothing made to order (ERP OS W5 P4): which run makes each line — only on a store with production.
  const make = useOrderMakeStatus(order.id, onShelf);

  return (
    <DetailSection title={`Items (${order.items.length})`} icon={ShoppingBag} testId="order-items">
      <ul className="divide-y divide-line-subtle">
        {order.items.map((item) => (
          <li key={item.id} className="flex items-start gap-3 py-3 first:pt-0">
            <span className="ui-inset flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden bg-surface-muted">
              {item.live?.imageUrl ? (
                <Thumbnail src={item.live.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <Package size={16} className="text-line-strong" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              {item.live?.productSlug ? (
                <Link prefetch={false} href={`/product/${item.live.productSlug}`} target="_blank" className="font-medium text-fg hover:text-info-fg hover:underline">
                  {item.productNameSnapshot}
                </Link>
              ) : (
                <span className="font-medium text-fg">{item.productNameSnapshot}</span>
              )}
              <p className="text-xs text-fg-muted">
                <UiText>{[formatVariantLabel(item.sizeSnapshot, item.colorSnapshot, "/"), `SKU ${item.skuSnapshot}`].filter(Boolean).join(" · ")}</UiText>
              </p>
              <p className="mt-0.5 text-xs text-fg-muted">
                {item.quantity} × {formatPrice(item.priceSnapshot)}
                {item.returnedQuantity > 0 && <span className="ml-2 font-medium text-warning-fg"><UiText>{item.returnedQuantity} returned</UiText></span>}
                {item.restockedQuantity > 0 && <span className="ml-2 text-fg-subtle"><UiText>{item.restockedQuantity} back in stock</UiText></span>}
              </p>
              {onShelf && fillOf.has(item.id) && <FillBadge line={fillOf.get(item.id)!} />}
              {make.on && make.lines.has(item.id) && <MakeLine orderId={order.id} line={make.lines.get(item.id)!} canMake={make.canMake} />}
            </div>
            <span className="shrink-0 text-sm font-medium tabular-nums text-fg">{formatPrice(orderLineAmount(item))}</span>
          </li>
        ))}
      </ul>

      {order.notes && (
        <p className="mt-3 rounded-lg bg-surface-muted px-3 py-2 text-sm text-fg">
          <span className="font-medium text-fg"><UiText>Customer note:</UiText> </span>
          {order.notes}
        </p>
      )}

      <dl className="ml-auto mt-4 max-w-sm space-y-1.5 border-t border-line-subtle pt-3 text-sm">
        <Row label="Subtotal" value={formatPrice(order.subtotal)} />
        {Number(order.discount) > 0 && <Row label="Discount" value={`−${formatPrice(order.discount)}`} tone="success" />}
        {/* A waived delivery keeps the zone's fee on the order; the total doesn't include it. */}
        <Row label="Shipping" value={order.shippingWaived ? `Free · ${formatPrice(order.shippingFee)} waived` : formatPrice(order.shippingFee)} />
        {adjustment !== 0 && (
          <Row label="Price adjustment" value={`${adjustment > 0 ? "+" : "−"}${formatPrice(Math.abs(adjustment))}`} tone={adjustment < 0 ? "success" : undefined} />
        )}
        <Row label="Total" value={formatPrice(order.total)} strong />
      </dl>

      {perms.adjustPrice && !order.deletedAt && (
        <div className="ml-auto mt-3 flex max-w-sm justify-end">
          {blocker ? (
            <BlockedHint><UiText>Price can&apos;t be adjusted: {blocker.charAt(0).toLowerCase() + blocker.slice(1)}.</UiText></BlockedHint>
          ) : (
            <Button variant="outline" size="sm" onClick={onAdjustPrice} data-testid="open-price-adjust">
              <BadgePercent size={14} aria-hidden="true" /> {adjustment !== 0 ? "Edit price adjustment" : "Adjust price"}
            </Button>
          )}
        </div>
      )}
    </DetailSection>
  );
}
