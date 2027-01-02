# The store's own tags

Settings › Tags holds one list of coloured tags for orders and customers. A store starts with none. Code:
`packages/shared/src/own-tags.ts` (rules), `apps/api/src/modules/own-tags` (storage and routes),
`apps/web/components/admin/own-tags` (chips and the Tags button).

## Where they show

- **Orders:** on the row and the order page; the Tags button on the order and on a selection; Filters › Tag (`?f.tag=`).
- **Customers:** on the row and the customer page; the Tags button on both; More filters › Your tag.
- **A customer's tags also show on their orders' pages**, after the word "Customer".

## Rules

- **Not the computed tags.** New, Repeat buyer, VIP, COD risk and the rest are worked out from orders and flags
  (`CustomerFact.tags`, rebuilt at any time). Own tags live in `OwnTag`, `OrderOwnTag` and `CustomerOwnTag`.
- **Nothing is deleted.** A tag can be switched off: it is no longer offered, and what carries it keeps it and can still
  drop it. A save that leaves a tag out keeps it, switched off.
- **A tag changes nothing else:** not the price, status, stock or books.
- **Staff only.** Tags are added to the admin list and detail answers, never to the shared order read that customer pages use.
- At most 40 tags, each 2 to 30 letters, no two alike whatever the capitals.
- Reading needs `orders.read`; tagging needs `orders.manage` or `customers.manage`; changing the list needs
  `settings.manage`. Tagging is in the activity log; changes to the list are in its history and can be put back.
- Two people saving the list: the second is told to reload (409 `TAGS_CHANGED`).
