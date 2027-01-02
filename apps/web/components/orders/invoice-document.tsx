import { formatVariantSuffix, readPaperDesigns, type Order, type PaperDesign, type StoreSettings } from "@clothing-brand/shared";
import { formatPrice, formatStoreDate, paymentStatusLabel } from "@/lib/format";
import { orderShippingCharged } from "@/lib/order-shipping";

/** What an invoice prints of an order. */
export type InvoiceOrder = Pick<
  Order,
  "orderNumber" | "createdAt" | "customerName" | "customerPhone" | "customerEmail" | "shippingAddressLine" | "shippingArea" | "shippingDistrict" | "shippingDivision" | "subtotal" | "discount" | "shippingFee" | "total" | "paymentMethod" | "paymentStatus"
> & { invoiceFields?: Order["invoiceFields"]; shippingWaived?: boolean | null; items: Array<Pick<Order["items"][number], "id" | "productNameSnapshot" | "sizeSnapshot" | "colorSnapshot" | "skuSnapshot" | "quantity" | "priceSnapshot">> };

/** The store's address on one line. */
export const storeAddress = (s: StoreSettings | undefined) => [s?.addressLine, s?.addressCity, s?.addressPostalCode].filter(Boolean).join(", ");

interface InvoiceDocumentProps {
  order: InvoiceOrder;
  store: StoreSettings | undefined;
  /** A look not saved yet (Settings › Papers); otherwise the store's own. */
  design?: PaperDesign;
}

/** The printable invoice paper itself — shared by the admin order invoice page and the
 * customer-facing account invoice page, which differ only in the surrounding back/print chrome. */
export function InvoiceDocument({ order, store, design = readPaperDesigns(store?.paperDesign).invoice }: InvoiceDocumentProps) {
  const address = storeAddress(store);
  return (
    <div className="border border-ink-200 p-8">
      <div className="mb-8 flex items-start justify-between border-b border-ink-100 pb-6 print:break-inside-avoid">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- a printed paper: the store's own logo, as uploaded */}
          {design.logo && store?.logoUrl && <img src={store.logoUrl} alt="" className="mb-2 h-10 w-auto object-contain" />}
          <h1 className="font-display text-2xl text-ink-900">{store?.storeName ?? "Store"}</h1>
          {design.address && address && <p className="text-sm text-ink-500">{address}</p>}
          {design.contact && store?.contactEmail && <p className="text-sm text-ink-500">{store.contactEmail}</p>}
          {design.contact && store?.contactPhone && <p className="text-sm text-ink-500">{store.contactPhone}</p>}
        </div>
        <div className="text-right">
          <h2 className="font-display text-xl text-ink-900">Invoice</h2>
          <p className="whitespace-nowrap text-sm text-ink-500">{order.orderNumber}</p>
          <p className="text-sm text-ink-500">{formatStoreDate(order.createdAt)}</p>
        </div>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-6 text-sm">
        <div>
          <p className="mb-1 text-xs uppercase tracking-wide text-ink-400">Bill To</p>
          <p className="font-medium text-ink-900">{order.customerName}</p>
          <p className="text-ink-600">{order.customerPhone}</p>
          {order.customerEmail && <p className="text-ink-600">{order.customerEmail}</p>}
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-wide text-ink-400">Ship To</p>
          <p className="text-ink-600">{order.shippingAddressLine}</p>
          <p className="text-ink-600">
            {[order.shippingArea, order.shippingDistrict, order.shippingDivision].filter(Boolean).join(", ")}
          </p>
        </div>
      </div>

      {order.invoiceFields && order.invoiceFields.length > 0 && (
        <dl className="mb-6 grid grid-cols-2 gap-x-6 gap-y-2 text-sm" data-testid="invoice-fields">
          {order.invoiceFields.map((f) => (
            <div key={f.name} className="min-w-0 print:break-inside-avoid">
              <dt className="text-xs text-ink-500">{f.name}</dt>
              <dd className="whitespace-pre-wrap break-words text-ink-900">{f.text}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mb-6 overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead className="border-b border-ink-200 text-left text-xs uppercase tracking-wide text-ink-500">
            <tr>
              <th className="pb-2">Item</th>
              {design.codes && <th className="pb-2">SKU</th>}
              <th className="pb-2 text-right">Qty</th>
              <th className="pb-2 text-right">Price</th>
              <th className="pb-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              // print:break-inside-avoid — a long order's item table shouldn't split a single row
              // across a page break; the global @page A4 sizing (see globals.css, shared with the
              // shipping-label sheet) already handles page geometry, so this is the one print
              // concern left specific to a variable-length table.
              <tr key={item.id} className="border-b border-ink-50 print:break-inside-avoid">
                <td className="py-2">
                  {item.productNameSnapshot}{formatVariantSuffix(item.sizeSnapshot, item.colorSnapshot)}
                </td>
                {design.codes && <td className="py-2 text-ink-500">{item.skuSnapshot}</td>}
                <td className="py-2 text-right">{item.quantity}</td>
                <td className="py-2 text-right">{formatPrice(item.priceSnapshot)}</td>
                <td className="py-2 text-right">{formatPrice(Number(item.priceSnapshot) * item.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ml-auto max-w-xs space-y-1 text-sm print:break-inside-avoid">
        <div className="flex justify-between text-ink-600">
          <span>Subtotal</span>
          <span>{formatPrice(order.subtotal)}</span>
        </div>
        {Number(order.discount) > 0 && (
          <div className="flex justify-between text-ink-600">
            <span>Discount</span>
            <span>−{formatPrice(order.discount)}</span>
          </div>
        )}
        <div className="flex justify-between text-ink-600">
          <span>Shipping</span>
          <span>{orderShippingCharged(order) > 0 ? formatPrice(orderShippingCharged(order)) : "Free"}</span>
        </div>
        <div className="flex justify-between border-t border-ink-200 pt-1.5 text-base font-medium text-ink-900">
          <span>Total</span>
          <span>{formatPrice(order.total)}</span>
        </div>
      </div>

      <p className="mt-8 border-t border-ink-100 pt-4 text-xs text-ink-400">
        Payment method: {order.paymentMethod === "COD" ? "Cash on Delivery" : "Paid online"} · Payment status: {paymentStatusLabel(order.paymentStatus)}
      </p>
      {design.note && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink-600" data-testid="document-note">{design.note}</p>}
    </div>
  );
}
