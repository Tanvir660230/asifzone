# Printed papers

Settings › Papers decides how invoices, purchase vouchers, supplier statements and payslips look. Shipping labels and the packing
sheet have their own settings.

| Choice | Notes |
|---|---|
| Paper size | A4, or an 80 mm / 58 mm receipt roll. The print page opens with it; another can still be picked there |
| Logo | Full sheet only. From Store & branding |
| Phone and email, shop address | From Contact & support |
| Product codes (SKU) | Invoice, full sheet only |
| Lines to sign on | Voucher, statement and payslip, full sheet only |
| Note at the bottom | The store's own words, up to 400 letters, any language |

- Each paper has its own look. Until something is saved, each keeps its built-in look.
- No choice changes an amount, an item or a number on a paper.
- Customers see the same invoice in their account, always as a full sheet.
- The note is part of the store settings, which anyone can read through the public settings API. Keep private things out of it.
- Every save is in Settings history and can be put back.

## Where it lives

- `packages/shared/src/paper-design.ts`: the choices, the built-in looks, reading and saving. `StoreSetting.paperDesign` holds only what
  differs from the built-in look.
- `apps/web/components/admin/documents/document.tsx`: the frame and the sheet. A new paper adds a kind in `paper-design.ts`, a name in
  `apps/web/lib/admin/papers.ts`, and uses `DocumentPage` and `DocumentSheet`.
- `apps/web/components/orders/invoice-document.tsx`: the full-sheet invoice, shared with the customer's account.
