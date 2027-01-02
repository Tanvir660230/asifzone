# Your fields

The store's own things to note on orders and customers: a birthday, a shop name, which wrapping. **Settings › Your fields** (owner only).

- Kinds: text, number, date, choice, yes/no. A field belongs to orders or to customers.
- The **kind and the place can't change after the first save**, so everything filled in still fits. Names and choices can be renamed.
- Nothing is deleted. A field or a choice is switched off: it is no longer offered, and what was filled in stays.
- **On the list** also shows it on the row in Orders or Customers.
- **New order** (order fields): Don't ask, Ask, or Required. Without a required field the order can't be made, a shop sale included.
  Website checkout never asks, and orders made before are not touched.
- **On the packing sheet** (order fields) prints it under the items, for whoever packs. The customer doesn't get that sheet.
- **On the invoice** (order fields) prints it above the items, on the full sheet and on a receipt roll. **The customer sees it too**, in
  their account, for orders already made as well: switch it on only for a field whose notes may be read by anyone. Off to start with.
- At most 30 fields, 25 choices each, 300 letters of text.

Staff fill them in on the order page and the customer page (card **Your fields**). Orders and Customers filter by one field at a
time; the filter is in the address, so it can be saved as a view. The orders export has a column per order field.

Fields are for staff. A customer gets only the ones set to print on the invoice, as a name and its words (`invoiceFieldsOf`).

Not yet: suppliers and employees (the rest of A5 in [BACKLOG.md](project/BACKLOG.md)).

Code: `packages/shared/src/own-fields.ts` (kinds and rules), `apps/api/src/modules/own-fields/`,
`apps/web/components/admin/own-fields/`, `apps/web/components/admin/settings/fields-pane.tsx`.
Tables: `OwnField`, `OrderOwnField`, `CustomerOwnField`. A value is stored as text in one fixed form per kind (`parseOwnFieldValue`).
