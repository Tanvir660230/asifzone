# Warnings: when the admin points something out

Settings › Orders & delivery › Warnings. Six numbers that were fixed in code. Each only decides **when** something is
pointed out; none changes an order, stock or the books. Changes are kept in Settings › History.

| Setting | Default | Where it shows |
|---|---|---|
| Cash on delivery order still not confirmed | 48 hours | Dashboard, and the Orders filter "COD not confirmed in time" |
| Two orders from one phone look like a duplicate | 48 hours | The order page and the Orders list |
| Delivered, but the courier hasn't paid | 7 days | Money & books alerts, Dashboard |
| Old item not back after an exchange | 5 days | A notice, and the exchange on the order |
| Show what to reorder early by (before the last day to order) | 3 days | Stock › Today |
| Stock will run out within | 7 days | The daily brief, and Products to act on |

Code: `packages/shared/src/alert-numbers.ts` holds the default, the range and the words of each. Read them with
`readAlertNumbers(await getSettings())`. To add one: a line there, a column on `StoreSetting`, the key in
`settings-context.ts` and `settings-fields.ts`.
