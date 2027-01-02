import { formatVariantSuffix } from "@clothing-brand/shared";
import type { InvoiceOrder } from "@/components/orders/invoice-document";
import { formatPrice, formatStoreDate, paymentStatusLabel } from "@/lib/format";
import { orderShippingCharged } from "@/lib/order-shipping";
import { DocumentLine, DocumentSheet, type Paper } from "./document";

/** An order's invoice on the narrow roll of a receipt printer: the same figures as the full sheet, one under another. */
export function InvoiceReceipt({ order, paper }: { order: InvoiceOrder; paper: Paper }) {
  const shipping = orderShippingCharged(order);
  const discount = Number(order.discount);
  return (
    <DocumentSheet kind="invoice" paper={paper} title="Invoice" number={order.orderNumber} date={formatStoreDate(order.createdAt)}>
      <div className="mb-3 border-b border-line-subtle pb-3">
        <p className="font-medium text-fg">{order.customerName}</p>
        <p className="tabular-nums text-fg">{order.customerPhone}</p>
        <p className="text-fg-muted">{[order.shippingAddressLine, order.shippingArea, order.shippingDistrict].filter(Boolean).join(", ")}</p>
      </div>
      {order.invoiceFields && order.invoiceFields.length > 0 && (
        <div className="mb-3 border-b border-line-subtle pb-3" data-testid="invoice-fields">
          {order.invoiceFields.map((f) => <p key={f.name} className="break-words text-fg"><span className="text-fg-muted">{f.name}:</span> {f.text}</p>)}
        </div>
      )}
      <ul className="mb-3 space-y-2 border-b border-line-subtle pb-3">
        {order.items.map((i) => (
          <li key={i.id} className="print:break-inside-avoid">
            <p className="text-fg">{i.productNameSnapshot}{formatVariantSuffix(i.sizeSnapshot, i.colorSnapshot)}</p>
            <DocumentLine label={`${i.quantity} × ${formatPrice(i.priceSnapshot)}`} value={formatPrice(Number(i.priceSnapshot) * i.quantity)} />
          </li>
        ))}
      </ul>
      <DocumentLine label="Subtotal" value={formatPrice(order.subtotal)} />
      {discount > 0 && <DocumentLine label="Discount" value={`−${formatPrice(discount)}`} />}
      <DocumentLine label="Shipping" value={shipping > 0 ? formatPrice(shipping) : "Free"} />
      <DocumentLine label="Total" value={formatPrice(order.total)} strong />
      <p className="mt-3 text-fg-muted">{order.paymentMethod === "COD" ? "Cash on Delivery" : "Paid online"} · {paymentStatusLabel(order.paymentStatus)}</p>
    </DocumentSheet>
  );
}
