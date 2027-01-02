"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { PaperDesign, PaperKind, StoreSettings } from "@clothing-brand/shared";
import { DocumentLine, DocumentSheet, PaperPreviewContext } from "@/components/admin/documents/document";
import { InvoiceReceipt } from "@/components/admin/documents/invoice-receipt";
import { InvoiceDocument, type InvoiceOrder } from "@/components/orders/invoice-document";
import { formatPrice } from "@/lib/format";

/** How wide each paper is drawn before it is fitted to the space beside the switches. */
const WIDTH: Record<PaperDesign["size"], number> = { A4: 680, "80mm": 302, "58mm": 219 };

const ORDER: InvoiceOrder = {
  orderNumber: "ORD-1001", createdAt: "2027-01-01T06:00:00.000Z", customerName: "Rahim Uddin", customerPhone: "01700000000", customerEmail: null,
  shippingAddressLine: "House 12, Road 5", shippingArea: "Mirpur", shippingDistrict: "Dhaka", shippingDivision: "Dhaka",
  subtotal: "2400", discount: "100", shippingFee: "70", shippingWaived: false, total: "2370", paymentMethod: "COD", paymentStatus: "UNPAID",
  items: [
    { id: "a", productNameSnapshot: "Cotton shirt", sizeSnapshot: "L", colorSnapshot: "Black", skuSnapshot: "SHIRT-BLK-L", quantity: 2, priceSnapshot: "800" },
    { id: "b", productNameSnapshot: "Panjabi", sizeSnapshot: "M", colorSnapshot: "White", skuSnapshot: "PNJ-WHT-M", quantity: 1, priceSnapshot: "800" },
  ],
};

const SHEETS: Record<Exclude<PaperKind, "invoice">, { title: string; number: string; signatures: string[]; who: string; lines: Array<[string, number] | [string, number, number]>; total: [string, number] }> = {
  voucher: { title: "Purchase voucher", number: "PUR-0012", signatures: ["Received by", "Approved by"], who: "Karim Fabrics", lines: [["Cotton shirt", 450, 20], ["Panjabi", 600, 10]], total: ["Total", 15000] },
  statement: { title: "Supplier statement", number: "SUP-0003", signatures: ["Prepared by", "Agreed by the supplier"], who: "Karim Fabrics", lines: [["Bill PUR-0012", 15000], ["Paid in cash", -10000]], total: ["Owed", 5000] },
  receipt: { title: "Payment receipt", number: "ORD-1001", signatures: ["Received by"], who: "Rahim Uddin", lines: [["Amount received", 500], ["Order total", 2370]], total: ["Still to pay", 1870] },
  payslip: { title: "Payslip · January 2027", number: "PAY-2027-01", signatures: ["Paid by", "Received by"], who: "Salma Akter", lines: [["Basic pay", 18000], ["Overtime", 1500], ["Advance taken", -2000]], total: ["Net pay", 17500] },
};

/** A made-up paper in the look being chosen, drawn by the same parts that print the real one. */
export function PaperExample({ kind, design, store }: { kind: PaperKind; design: PaperDesign; store: StoreSettings }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const width = WIDTH[design.size];
  const sheet = kind === "invoice" ? null : SHEETS[kind];
  return (
    <div ref={box} className="w-full overflow-hidden">
      {/* Only looked at: nothing in it is a control. */}
      <div style={{ width, zoom: room ? Math.min(1, room / width) : 1 }} className="mx-auto bg-surface shadow-sm" role="img" aria-label="An example in this look" data-testid="paper-example">
        <PaperPreviewContext.Provider value={design}>
          {!sheet ? (
            design.size === "A4" ? <InvoiceDocument order={ORDER} store={store} design={design} /> : <InvoiceReceipt order={ORDER} paper={design.size} />
          ) : (
            <DocumentSheet kind={kind} paper={design.size} title={sheet.title} number={sheet.number} date="1 Jan 2027" signatures={sheet.signatures}>
              <p className="mb-3 font-medium text-fg">{sheet.who}</p>
              {sheet.lines.map(([label, amount, count]) => (
                <DocumentLine
                  key={label}
                  label={count ? `${label} · ${count} × ${formatPrice(amount)}` : label}
                  value={amount < 0 ? `−${formatPrice(-amount)}` : formatPrice(amount * (count ?? 1))}
                />
              ))}
              <DocumentLine label={sheet.total[0]} value={formatPrice(sheet.total[1])} strong />
            </DocumentSheet>
          )}
        </PaperPreviewContext.Provider>
      </div>
    </div>
  );
}
