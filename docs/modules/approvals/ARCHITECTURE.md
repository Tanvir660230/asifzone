# Approvals — architecture (ERP OS W4)

## Price-cut approval

- **Policy** (`ApprovalPolicy` singleton, owner only): `priceCutPercent` (percent of the order's items subtotal) and
  `priceCutAmount` (major units). Both empty = off, which is the state every store starts in. The policy is not on
  `StoreSetting`, because `GET /api/settings` is public. Changes are kept in the config history (scope `approval-policy`)
  and can be put back.
- **Rule** (`priceCutNeedsApproval` in `@clothing-brand/shared`, pure):
  - The whole resulting cut is measured, so two small cuts can't add up past the limit.
  - A surcharge never waits, and neither does a cut no bigger than the one already on the order.
  - Holders of `orders.approve_price_cut` (OWNER and MANAGER) never wait.
- **Where it applies** (enforced on the API):
  - `PATCH /api/orders/:id/price` (Adjust price): past the limit, the usual locks run first (booked, paid, finished).
    Then a `PriceApproval` is filed and the response is **202** with `pendingApproval`. The order is unchanged.
  - `POST /api/orders/admin` (New order with an agreed total): the order is made at the normal price, with free delivery
    still applied, and the cut waits. "Paid now" or "Sold in the shop" past the limit is refused with 409
    `PRICE_CUT_NEEDS_APPROVAL`, because a paid total is frozen (PL-7).
- **Requests** (`PriceApproval`, never deleted):
  - Statuses are PENDING, APPROVED, REJECTED and WITHDRAWN. A newer request on the same order withdraws the older one.
  - Approving runs the normal `adjustOrderPrice`, so an order that can no longer take the cut refuses and the request
    stays pending. Deciding twice gives 409 `ALREADY_DECIDED`.
  - Both the request and the decision are noted on the order's timeline.
- **Routes**:
  - `GET /api/orders/price-approvals?status=pending|decided` and `POST /api/orders/price-approvals/:id/approve|reject`
    need `orders.approve_price_cut`.
  - `GET /api/orders/:id/price-approval` needs `orders.read`.
  - `GET|PUT /api/settings/approval-policy`, with `/history` and `/history/:id/restore`, need `settings.manage`.
- **UI**:
  - Orders › Price approvals (`/admin/orders/price-approvals`): the waiting and decided lists, the rule, and the rule's
    changes. It isn't a daily tab; it's reached from the All orders notice and from search.
  - The order page shows a notice with Approve and Don't approve buttons.
  - The Adjust price toast says "Sent to the owner for OK".

Not covered: free delivery on its own doesn't count as a cut, and coupons follow their own rules.
