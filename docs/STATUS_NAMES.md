# Status names

What the team calls each order status. **Settings › Status names**, one setting per store. Any language, up to 20 letters.

- Only the word changes. Stock, courier, ads, accounts, rules and reports go by the status itself. Statuses can't be added or removed.
- Staff read the new name on Orders, one order, its five steps, calls, the customer's page, filters, rules and the team report.
- Customers keep the built-in names: their account, the tracking page, SMS, email, and an order put into an Inbox reply.
- Two statuses can't have the same name.
- A name the store gave shows as it was typed, whichever language a person reads the console in ([ADMIN_LANGUAGE.md](ADMIN_LANGUAGE.md)).

Nothing set: the built-in names. Only what differs is stored. Changes are in Settings › Settings history and can be put back.
Like the other store settings, the names can be read by anyone who asks the shop's public settings address, so don't write anything private in one.

Messages the server writes itself ("ORD-1 is packed, nothing to pack") and work lists such as "Ready to book" keep their own words.

Code: `packages/shared/src/status-words.ts` (rules), `StoreSetting.orderStatusWords`, `GET /api/auth/me` (hands them to the console),
`apps/web/lib/status.ts`, `apps/web/components/admin/settings/status-names-pane.tsx`. In the console use `orderStatusLabel`; for anything a
customer reads, `customerOrderStatusLabel`.
