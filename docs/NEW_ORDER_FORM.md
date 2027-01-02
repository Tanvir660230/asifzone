# New order form

What staff fill in when they enter an order by hand. **Settings › New order form**, one setting per store.

- Phone, name, address and items are always there.
- Email, where they saw us and order notes: Hidden, Behind a button, Shown or Required.
- Coupon: Hidden, Behind a button or Shown.
- Agreed price and free delivery, sold in the shop, already paid: Hidden or Shown.
- The four cards (Customer, Delivery address, Your fields, Items) go in any order.

Without a required part the order can't be made, a shop sale included; the server checks it as well. Website checkout is not
affected, and neither are orders made before. Hiding a part takes it off the form, not away from anyone's permissions.

A hidden part that already has something in it still shows, for example the email of an incomplete order.
The store's own fields have their own setting under Settings › Your fields ([OWN_FIELDS.md](OWN_FIELDS.md)).

Nothing set: the form is as it was before this setting. Only what differs is stored. Changes are in Settings › Change history and can be put back.

Code: `packages/shared/src/new-order-form.ts` (rules), `StoreSetting.newOrderForm`,
`apps/web/components/admin/settings/new-order-pane.tsx`, `apps/web/components/admin/orders/new-order-form.tsx`.
