# Order Operations — operator runbook

How the order workflow from the Order Operations plan (phases 0–5) runs day to day, what still needs a person outside
the code (M1, M7; M6 is resolved), and how to release it. The design reasons live next to the code; this file is the checklist.

## Where things are

| Page | What it is for |
| --- | --- |
| Orders (`/admin/orders`) | The daily work list. Finished orders are left out; a search still finds every order. Queues: Needs action, Call now / Call later / Escalated, Ready to book, Handover pending, Coming back, To inspect, Discrepancy, Stuck in transit, Return overdue, Courier issues, refund queues. |
| Dispatch scan (`/admin/orders/dispatch`) | Scan parcels into the courier's hands; confirming the batch records the handover. The last parcel scanned opens beside the batch with its items; **Check contents** ticks each item as its SKU is scanned. |
| Returns in (`/admin/orders/returns-in`) | **Receive and inspect** (default, `returns.manage`): scan a parcel that came back, say what is in it, confirm — see [Receive and inspect](#receive-and-inspect). **Quick receipt (batch)**: records that parcels are back; "Finish N parcels" then puts them into stock together, or finish them later from Orders › To inspect. When the shelf was counted after a parcel was scanned back, every way of receiving it asks whether that count had it — answered yes, the order is closed and stock stays as counted. |
| Order history (`/admin/orders/history`) | Finished orders, read-only, searchable by order number, phone, tracking or consignment code, with date / payment / status filters. |
| System health › Courier | Webhook health (Phase 0): events received, refused calls, poll pace. |
| Home › Parcels to receive / to inspect | Counts of Coming back, Return overdue and To inspect, linking to those queues — the one list of parcels on their way back (blueprint P1.5). Coming back includes a parcel cancelled after it shipped without a Steadfast booking. Overdue = longer than `returnNotBackDays` (Settings › Dispatch, 14 days by default) since the courier reported the return. |

### When is an order finished (Order history)?

`apps/api/src/modules/orders/order-history.ts` is the one definition. An order is finished only when it is delivered,
partly delivered, cancelled, returned or refunded **and** none of these is still open:

- money owed or held (delivered: fully paid; cancelled / returned: nothing of the customer's held)
- a COD delivery not yet in a Steadfast payout (the payout sync sets `Shipment.courierPayoutRef`)
- a shipment leg waiting for review (`NEEDS_REVIEW`, `EXCESS_REVIEW`)
- a partial delivery not reconciled
- a unit still due back, or a parcel in hand but not inspected
- a pending return / exchange request or a requested refund

A parcel booked on a courier account the store can't read (`Order.courierExternal`, e.g. a supplier's reseller account)
is settled outside — its COD goes to that account holder and a refused parcel goes back to them — so the Steadfast payout
and the "unit due back" conditions are not asked of it (2026-12-01); money, partial, review and request conditions still are.

Nothing is moved or archived. When new work appears (a refund request, a review flag, a second return), the order goes
back on the work list by itself. Customer name, phone and address of a finished order can't be edited (409
`ORDER_FINISHED`). Corrections go through refunds, returns, payments and the finance workflows, which keep their own trail.

## M1 — Steadfast callback URL and token (each store)

The webhook accepts a call only when it carries the store's own token, either as `?token=` or as the panel's "Auth
token" (`Authorization: Bearer`). The token is a value of our own choosing, stored in Settings › Integrations › Steadfast
(`STEADFAST_WEBHOOK_TOKEN`). Never paste it into chat or a ticket.

For **each store** (Asif Zone, Nasihamart):

1. Admin › Settings › Integrations › Steadfast: the webhook token shows as set. If it isn't, generate a long random
   value and save it there.
2. Steadfast merchant panel › API / Webhook:
   - Callback URL: `https://<store API domain>/api/courier/steadfast/webhook`. Each store points at its own domain.
   - Auth token: the same value as step 1, copied straight from one screen to the other.
3. Save, then wait for the next parcel status change, or ask Steadfast to resend one.
4. Check admin › System health › Courier. It should show events received in the last 48 hours and no new "bad token"
   or "missing token" refusals. Or run the read-only check under [After deploy](#after-deploy--read-only-checks).

If refusals appear with reason `bad_token`, the panel and the store hold different tokens: redo step 2. With reason
`not_configured`, step 1 is missing. Until the webhook is proven, the 15-minute status poll keeps orders moving, and
Phase 0 keeps that poll at its safe pace.

## M6 — Steadfast return sticker (resolved 2026-10-31)

Photos of real parcels settled it. The codes the scanner knows (`apps/api/src/modules/parcel-scans/parcel-resolve.service.ts`):

| Code on the parcel | Example | Names |
| --- | --- | --- |
| Steadfast return slip barcode | `003-0102-001-00311971298` | consignment `311971298` (the last group, zero padding dropped) |
| Steadfast parcel label barcode | `002-0356-001-00311971298` | the same consignment |
| Steadfast QR | `https://steadfast.com.bd/tl/…` | `Order.courierTrackingLink`, matched whole (stored for every booking) |
| Our label barcode | `SFR261028ST6E69CA9BD` | `Order.trackingNumber` |
| Our label "Parcel" number | `313808106` | the consignment id |
| Order number / invoice | `ORD-20261025-8HSXRG` | the order |
| A code linked by hand | any | `ParcelCodeAlias` — Returns in › Unknown code › Link and open |
| A product SKU / variant barcode | `PC-BLK-S` | every open parcel holding it — the operator picks, never the first |
| A customer phone | `01911133943` | that customer's open parcels — the operator picks |

Anything else is **Unknown code**: nothing changes. Another store's parcel lives in its own database, so it is unknown
here too. A new courier format is added in `scanCodeCandidates` / `steadfastSlipConsignment`
(`packages/shared/src/parcel-scan.ts`) with a test.

## Receive and inspect

Owner decisions D1–D6, 2026-10-31. A parcel in hand is received in one confirmation; **no return request is needed
first**, and scanning alone never creates one. What the confirm does, in one transaction under the order lock
(`parcel-receive.service.ts`):

1. **The outcome**, when the courier hasn't reported one (order still Shipped). *Kept nothing* → Cancelled, with **no
   customer SMS** (D3). *Kept some* → Partly delivered, reconciled: what they kept stays sold and is never restocked.
   A partial delivery Steadfast reported but nobody reconciled is reconciled here; kept nothing → Returned.
2. **The inspection**, per item: *good* goes back on sale; *damaged* is taken in and written off at the line's cost;
   *missing*, *wrong item* and *other* stay **waiting** (D1, D2) — the order stays under To inspect until they arrive
   (receive again) or someone writes them off. Scanning an item's own SKU on the open parcel counts it good.
3. **The courier's money** (`payments.record`, D4). Expected COD is shown; the amount handed over is entered by hand. A
   difference needs a reason (Partial delivery, Customer refused, Courier charge only, COD adjustment, Other). If the
   customer kept something, the money pays for that first; the rest — and all of it on a refused parcel — is a **return
   charge** (courier cost recovered, PAYMENT_LEDGER §5a), never a sale. Money already on the order (by hand, or
   Steadfast's figure settled automatically) is never recorded twice (409 `MONEY_ALREADY_RECORDED`). The courier charge
   (`courier_costs.record`) goes on the parcel's shipment record as *entered*. Without the permission the parcel is
   still received, without money.
4. **The record**: a `ParcelReceipt` row (who, when, code scanned, status before / after, every count, the money and
   reason, the stock entries written) and a timeline note.

Duplicates and races: the confirm carries an Idempotency-Key (a retry or double tap returns the first receipt); the card's
`version` makes a receipt from a stale card fail with "just received by …" (two operators, or the courier changed it);
quantities above what can still come back are refused on the server.

**Corrections** (D6): *Correct this receipt* in the parcel's history. Good → damaged writes the unit off; damaged → good
reverses the write-off exactly; good / damaged → never in the parcel takes the unit out of stock again on the order
(`unreceiveOrderLines`) and leaves it waiting. A reason is required; nothing is edited. Once the receipt's month is
closed in the books only the owner can correct it.

## M7 — USB scanner acceptance checklist

Run once per scanner model, on the station's real computer and browser.

1. Scanner set to keyboard (HID) mode, US layout, **Enter** as suffix, no prefix.
2. Open Dispatch scan. The scan box has focus on load and keeps it after every scan.
3. Scan one booked parcel's label barcode. It shows green **Accepted** with a beep.
4. Scan the same label again. It shows **Already scanned in this batch**, with no second row.
5. Scan any non-store barcode (a product barcode). It shows **Unknown code** and nothing changes.
6. Scan 20 labels quickly, about one a second. All 20 rows appear, none are lost or merged.
7. Click elsewhere on the page, then scan. The code still lands in the scan box and no shortcut fires (for example
   **N** must not open New order).
8. Unplug the network and scan one label. It shows **Waiting**, and Confirm stays off. Plug it back: the scan is
   judged, then Confirm works.
9. Confirm the batch. The parcels show the handover time, and their order status is unchanged.
10. Returns in › Quick receipt: scan a cancelled parcel's label. It is **Received**; its stock is unchanged until the
    order is inspected. Returns in › Receive and inspect: scan the Steadfast return slip; the parcel opens with its items.
11. With the cursor in a quantity or note field, scan a parcel: the field keeps its value and the code is taken as a scan.
12. If a step fails, test the camera fallback (Scan with camera) on a phone: same results expected.

Record the scanner model, browser and result. A failure at step 1 or 6 is a scanner setting; steps 2–10 are app
behaviour, so report those.

## Why scan facts sit on the order

Handover and receipt times live on `Order`, not `Shipment`, for three reasons:

- A scanned code resolves to an order.
- Each physical parcel the store sends is one order's consignment. An exchange's replacement is its own order.
- Orders from before shipment legs existed have no `Shipment` row.

A second return on the same order is handled. Deciding it clears the earlier receipt on the order, so the new parcel is
expected back; the earlier receipt stays on the timeline and in its scan batch. Move these facts to `Shipment` only if
one order ever ships as several parcels; the app has no split shipments today.

## Settings that change behaviour

| Setting | Default | Meaning |
| --- | --- | --- |
| Shipped SMS trigger | Booking | When the "shipped" SMS goes out. Moving it to Handover (the dispatch scan) is an owner decision after the scanning pilot. |
| Confirmation: unanswered limit / escalate after / retry gap / next-day hour | 4 / 72 h / 120 min / 10:00 | Customer confirmation calls (phase 3). |
| Ask the customer about a parcel after | 3 days | Calls › Parcels lists parcels still with the courier after this many days. Staff call or send the ready WhatsApp message and record what the customer said; the parcel comes back on the list after 48 h (will take it), 24 h (messaged) or 4 h (no answer) if it is still out. Order status, stock, money and the courier are never changed. |
| Call new orders first for | 60 min | Take next call and calling mode give an order placed within this many minutes that nobody has called, then a due callback, then the oldest. 0 turns it off. The Call now list keeps its own order. |
| Wait for the SMS confirm link | 15 min | A new order whose SMS carries the confirm link stays in Call later this long before it comes up in Call now (was a fixed 120 minutes). |
| Stuck in transit / Return overdue | 6 / 14 days | Parcel monitoring (phase 5). |

The Handover pending queue covers bookings from the last 7 days, so parcels shipped before scanning started don't fill it.

## Release

Migrations are additive (new columns with defaults, new tables, indexes, triggers; no DROP) and run in this order:

1. `20261201100000_courier_sync_health`: phases 0–1
2. `20261201200000_order_list_ux`: phase 2
3. `20261201210000_order_status_changed_at`: phase 2; backfills from the status timeline
4. `20261202100000_order_confirmation`: phase 3
5. `20261203100000_parcel_scans`: phase 4
6. `20261204100000_courier_automation`: phase 5

`deploy.sh` runs `prisma migrate deploy` per store, so deploy each store in turn. All six also applied cleanly to a
copy of the demo mirror.

## After deploy — read-only checks

Run through the read-only SQL access, once per store:

```sql
-- 1. All six migrations applied
SELECT migration_name, finished_at IS NOT NULL AS done FROM "_prisma_migrations"
WHERE migration_name >= '20261201100000' ORDER BY 1;
-- 2. statusChangedAt backfilled (expect 0)
SELECT count(*) FROM "Order" WHERE "statusChangedAt" < "createdAt";
-- 3. Behaviour unchanged by default (expect BOOKING, 6, 14)
SELECT "shippedSmsTrigger", "stuckInTransitDays", "returnNotBackDays" FROM "StoreSetting";
-- 4. Webhook health, last 48 h (M1)
SELECT count(*) AS events FROM "CourierWebhookEvent" WHERE "receivedAt" > now() - interval '48 hours';
SELECT reason, count(*) FROM "CourierWebhookRejection" WHERE "receivedAt" > now() - interval '48 hours' GROUP BY 1;
-- 5. Both triggers present (append-only call log; status-change time)
SELECT tgname FROM pg_trigger WHERE tgname IN ('OrderConfirmationAttempt_append_only', 'Order_status_changed_at');
-- 6. Work list vs history split (sanity: history holds most delivered orders)
SELECT status, count(*) FROM "Order" WHERE "deletedAt" IS NULL GROUP BY 1 ORDER BY 1;
-- 7. The daily courier check ran (after 08:30 store time the next day)
SELECT day, outcome, "stuckInTransit", "returnOverdue", "handoverPending", message FROM "CourierAutomationRun" ORDER BY day DESC LIMIT 3;
```

In the admin, check Orders › Order history and a queue view (Call now, Coming back). Each lists only its own orders.

Performance: `apps/api/scripts/perf/orders-list-p95.ts` (200-row pages, including the work list and history views) and
`scripts/perf/history-split.ts` (how a database splits between the two). Run them against a copy, never production.
