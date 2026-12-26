import { Check, X } from "lucide-react";
import type { Order } from "@clothing-brand/shared";
import { Money } from "@/components/ui/money";
import { cn } from "@/lib/utils";
import { isDeliveryLate, isOrderOnItsWay, orderHeadline } from "@/lib/account";
import { formatDateShort } from "@/lib/format";

/**
 * The order, placed (the tahafi preset's confirmation page): one white card like an iPhone's success screen — the olive
 * tick, the thanks, and what the shopper wants to keep: the order number, when it arrives and what to pay. Every value
 * is the order's own. Tracking an order opens the same page, so once the order has moved on the card says where it is
 * instead of thanking for it again.
 */
export function TahafiOrderTag({ order, arrives }: { order: Order; arrives: { minDate: Date; maxDate: Date } }) {
  const firstName = order.customerName.split(" ")[0];
  const justPlaced = order.status === "PENDING";
  const onItsWay = isOrderOnItsWay(order.status);
  const stopped = order.status === "CANCELLED" || order.status === "RETURNED" || order.status === "REFUNDED";
  const headline = orderHeadline(order.status);
  return (
    <div className="mx-auto mb-8 max-w-md rounded-[1.75rem] bg-surface px-6 pb-6 pt-8 text-center shadow-[var(--panel-shadow)] sm:mb-10">
      <span aria-hidden="true" className={cn("mx-auto flex h-14 w-14 items-center justify-center rounded-full", stopped ? "bg-surface-muted text-fg-muted" : "glossy bg-sale-500 text-white")}>
        {stopped ? <X size={28} strokeWidth={2.5} /> : <Check size={28} strokeWidth={2.5} />}
      </span>
      <h1 className="mt-4 font-display text-[1.75rem] leading-tight text-fg">{justPlaced ? `Thank you, ${firstName}` : headline.title}</h1>
      <p className="mt-1 text-[0.9375rem] text-fg-muted">{justPlaced ? "Your order is placed." : headline.detail}</p>
      <dl className="mt-6 divide-y divide-line-subtle rounded-[1.125rem] bg-canvas text-left text-[0.9375rem]">
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <dt className="text-fg-muted">Order</dt>
          <dd className="font-semibold tabular-nums text-fg">{order.orderNumber}</dd>
        </div>
        {onItsWay && !isDeliveryLate(arrives.maxDate) && (
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-fg-muted">Arrives</dt>
            <dd className="font-semibold text-fg">
              {formatDateShort(arrives.minDate)} – {formatDateShort(arrives.maxDate)}
            </dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <dt className="text-fg-muted">{order.paymentMethod === "COD" && onItsWay ? "Pay on delivery" : "Total"}</dt>
          <dd className="font-semibold tabular-nums text-fg">
            <Money value={order.total} />
          </dd>
        </div>
      </dl>
    </div>
  );
}
