# Printed papers

Settings › Papers decides how invoices, payment receipts, purchase vouchers, supplier statements and payslips look. Shipping labels and the packing
sheet have their own settings.

| Choice | Notes |
|---|---|
| Paper size | A4, or an 80 mm / 58 mm receipt roll. The print page opens with it; another can still be picked there |
| Logo | Full sheet only. From Store & branding |
| Phone and email, shop address | From Contact & support |
| Product codes (SKU) | Invoice, full sheet only |
| Lines to sign on | Receipt, voucher, statement and payslip, full sheet only |
| Note at the bottom | The store's own words, up to 400 letters, any language |

- Each paper has its own look. Until something is saved, each keeps its built-in look.
- No choice changes an amount, an item or a number on a paper.
- Customers see the same invoice in their account, always as a full sheet.
- The note is part of the store settings, which anyone can read through the public settings API. Keep private things out of it.
- Every save is in Settings history and can be put back.

## Payment receipt

On an order, **Payments & refunds › Receipt** beside each payment opens one for the customer: what was received, when and how, then the
order's total, what was received in all and what is still to pay. Those are the payment ledger's figures on the day it is opened, and the
paper says which day.

- It has no number of its own; it carries the order's.
- The note staff wrote with a payment prints only when **Print the note** is ticked on the print page.
- A return charge prints without the order's balance, and so does a payment on a cancelled, returned or refunded order.
- A cancelled payment has no receipt.

## Where it lives

- `packages/shared/src/paper-design.ts`: the choices, the built-in looks, reading and saving. `StoreSetting.paperDesign` holds only what
  differs from the built-in look.
- `apps/web/components/admin/documents/document.tsx`: the frame and the sheet. A new paper adds a kind in `paper-design.ts`, a name in
  `apps/web/lib/admin/papers.ts`, and uses `DocumentPage` and `DocumentSheet`.
- `apps/web/lib/admin/payment-receipt.ts`: what a receipt says.
- `apps/web/components/orders/invoice-document.tsx`: the full-sheet invoice, shared with the customer's account.
