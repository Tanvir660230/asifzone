# Warehouse Operations

How an order's physical journey is shown, picked, printed and checked. Read with `docs/ORDER_OPERATIONS.md` (queues,
scanning, confirmation calls) and `docs/ORDER_STATE_MACHINE.md` (statuses and their effects).

Branch `feat/warehouse-ops` (2026-10-31) also carries the unified scanner (receive without a return request, item-level
inspection, courier money, receipt corrections — `docs/ORDER_OPERATIONS.md` "Receive and inspect"), merged in from
`feat/unified-scanner` (§7).

## 1. What was already right, and what was missing

Kept as they are (verified in code and tests, 2026-10-31):

- One state machine (`packages/shared/src/order-state.ts`); SHIPPED moves no stock; cancellation after shipping restocks
  only on physical receipt; returns restock only on receipt + inspection (owner decision M2).
- Booking and handover are already separate facts: `courierBookedAt` vs `handedOverAt` (dispatch scan), plus
  `receivedBackAt` and `returnInspectedAt`. `shippedSmsTrigger` (BOOKING | HANDOVER) decides when the "shipped" SMS goes.
- Steadfast: every status is stored raw; only `delivered`, `partial_delivered` and `cancelled` move the order; a late word
  never reopens a finished order; webhook + poll are deduplicated; `CourierStatusChange` logs every change.
- "Courier issues" already includes `hold`, `unknown` and every `*_approval_pending` (live audit item 5 is fixed on main).

Missing, and built on this branch:

| Gap | Built |
| --- | --- |
| Staff read SHIPPED as "left the building" | `describeParcel` — one stage per parcel from the physical facts (§2) |
| No age, priority or next action per courier state | Same function: `since`, `ageHours`, `overdue`, `priority`, `nextAction` |
| Conflicts (booked-but-PACKED, Delivered vs courier partial…) visible only in SQL | Exception Center (§5) |
| Cancel after booking leaves the Steadfast booking live, silently | `cancelInCourierPanel` exception (Steadfast's API has no cancel — §6) |
| No product-wise picking | Pick list + packing sheets (§3) |
| No product labels | Product label page: Code128 + QR of the variant barcode, else SKU (§3) |
| Printing untracked; reprints invisible | `PrintRun` / `PrintRunItem`, append-only, reprint detection (§3) |
| 19 queues, no order of work | Today page: five stages + exceptions (§5) |

## 2. Parcel stage (`packages/shared/src/parcel-lifecycle.ts`)

The order status says what the business decided; the parcel stage says where the parcel physically is, as far as the
facts prove. Derived on read, never stored, never moves stock or money.

| Stage | Facts | Next action | Late after |
| --- | --- | --- | --- |
| NOT_BOOKED | open order, no consignment | — | — |
| BOOKED_WITH_US | consignment, no handover, courier `pending`/`in_review`/none | Hand to rider, scan out | 24 h |
| WITH_COURIER | handover recorded | — | stuckInTransitDays |
| ON_HOLD | `hold` | Call customer, update Steadfast | now (priority 3) |
| UNKNOWN | `unknown`, `unknown_approval_pending`, or a failing sync | Check Steadfast panel / support | 24 h |
| DELIVERY_CONFIRMING | `delivered_approval_pending`, `partial_delivered_approval_pending` | — (order stays open) | 72 h |
| CANCEL_CONFIRMING | `cancelled_approval_pending` | — | 72 h |
| PARTIAL_TO_RECONCILE | PARTIALLY_DELIVERED, not reconciled | Reconcile units | — |
| CANCEL_IN_COURIER_PANEL | CANCELLED, booked, no handover/receipt, courier still `pending`/`in_review` | Cancel in Steadfast panel, or receive when back | now |
| RETURNING | units owed back, not received | Scan in on arrival | returnNotBackDays |
| RETURN_TO_INSPECT | received, not inspected | Inspect each item | 48 h |
| DELIVERED / CLOSED | finished | conflicts only | — |

What Steadfast can't tell us, so the stage never claims it: `pending` is both "waiting for rider" and "rider has it" (no
pickup status exists); `cancelled` is both "cancelled before pickup" and "failed, coming back"; `*_approval_pending` is the
rider's word. Only our own handover scan proves the parcel left; only the return scan proves it is back.

## 3. Picking, packing, printing

- `POST /api/warehouse/pick-list {orderIds ≤ 300}` → lines grouped by variant (category → product → size S<M<L… → colour),
  each with the orders it serves; one packing sheet per order (customer, address, COD to collect from the payment ledger,
  courier note, label barcode, lines, print history). Orders not to be picked are returned as `skipped` with a reason:
  PENDING (not confirmed), already handed over, finished/cancelled, in Trash, not found. Read-only.
- `GET /api/warehouse/product-labels?search|variantIds` → variants with `code` = barcode, else SKU (0 of 146 live variants
  have a barcode, so SKU is the working default). The label carries the same code as Code128 and QR, so the existing
  scanner resolves either.
- `POST /api/warehouse/print-runs` (orders.manage) records PICK_LIST, PACKING_SHEET, COURIER_LABEL, PRODUCT_LABEL or
  MANIFEST. Idempotent on `clientRunId` (unique index; a race or retry returns the first run). Reprint = this order/variant
  printed before in this kind, decided inside a serializable transaction. A courier-label reprint needs a reason. Both
  tables are append-only (trigger). Printing changes nothing else.
- `GET /api/warehouse/print-runs?orderId|kind` — history.

UI: Orders → select → **Pick list** (`/admin/orders/pick-list`); **Product labels** (`/admin/orders/product-labels`, 50×25
(default), 50×30 or 38×25 mm stickers, one label per page, size remembered per device); the courier-label page logs each print and asks why on a reprint. The packing
sheet's tick boxes are an on-screen aid only; packing verification by scan belongs to the scanner branch.

**The 50 × 25 sticker** (`lib/sticker-layout.ts` geometry, `lib/sticker-canvas.ts` drawing) is a bitmap at the printer's
own dots — 400 × 200 at 203 dpi, 591 × 295 at 300 dpi (the page's Printer choice, remembered per device), pure black and
white, printed at exactly 50 × 25 mm with no resampling. Layout: frame; store logo (Settings) + the **Text beside the
logo** (`StoreSetting.labelTagline`, e.g. OUTERWEAR); the product's **Sticker name** and **Sticker tag**
(`Product.labelName` / `labelTag`, product form › Basics; empty = product name minus a trailing colour, no tag); SIZE
(white on black) and COLOR cells; Code 128 of the code (variant barcode, else SKU) with its text, centred; a QR of the
same code. Bars are whole dots, at least 0.125 mm (1 dot at 203, 2 at 300), 10-module quiet zones; QR squares are 3 dots
(203) / 4 dots (300) with a 4-module quiet zone clear of every mark. A code too long for that is refused per sticker,
never squeezed. `e2e/product-labels.spec.ts` decodes every printed bitmap with zxing (both codes) at both resolutions.
The 50 × 30 and 38 × 25 sizes keep the classic layout (`components/admin/product-labels/classic-label.tsx`).

**Supplier lists** (Product labels › Supplier lists; `LabelBatch` / `LabelBatchLine`, `/api/warehouse/label-batches`,
read orders.read, write orders.manage): a list per purchase — name, supplier, and per size the **ordered** count and,
once the goods are in, the **received** count. One table per sticker name + tag, a row per colour, a column per size.
**Print stickers** sends the list to Print with the received count where counted, else the ordered one. Labels only:
no stock, purchase-order or money effect (Tahafi's products are untracked and can't use purchase orders).

Search → **Add all** adds every size and colour found (one each). The admin shell turns into plain blocks when printing
(`print:block`), so a multi-page print (stickers, pick lists, packing sheets) gets every page, not one screen's worth.

### 3.5 Print in-stock orders first (2026-12-14)

A courier label printed for an order whose piece is not on the shelf goes wrong after the print (the label sits, gets
lost, or the parcel goes out short). `POST /api/warehouse/print-readiness {orderIds ≤ 300}` (orders.read,
`modules/warehouse/print-readiness.ts`) answers per order **READY**, **SHORT** (a piece is not on the shelf),
**UNCONFIRMED** (still PENDING) or **HELD** (a hold not over), with the missing lines, plus the missing pieces per variant.

- On the shelf = `max(0, stock + units on PENDING…PROCESSING orders)` (variant stock is net of those — count.service).
- Those pieces go to **every** waiting order of the variant, not only the asked ones, in the order the shop packs:
  label already printed (that parcel is being made) → PROCESSING → CONFIRMED → on hold → PENDING, oldest first in each.
  So a new order never shows ready by taking the piece an older confirmed order is owed.
- Products not stock-tracked are always ready; attar filled to order uses its own fill readiness (fill-status.service).
  Orders already packed or later are ready (the pieces are in the bag; a reprint).
- Read-only and derived: nothing reserved, nothing stored, never a sold-out mark. Stock 0 only means "not here yet" —
  Tahafi still sells it (the supplier brings it).

Print page (`/admin/orders/print-labels`, `components/admin/print/print-stock-split.tsx`): three tiles — **Ready to
print**, **Not in stock yet**, **Check first** — each selects its group with one tap. The page opens on **every
confirmed order**, ready and not-in-stock alike (every order if the check fails); only unconfirmed and held orders stay
out. Changed 2026-12-18: stock is often received after the print, and opening on the ready group alone silently left
out six booked Tahafi orders on 17 Dec, which then missed the courier. A selected order whose piece the stock doesn't
show gets a note ("check it's on the shelf") with **Not here — leave it out**; a selected unconfirmed or held order gets
a warning with **Leave it out**. **What the stock doesn't show** lists the pieces to find (product — colour · size,
short, orders) and those orders with what they need. The order checklist badges orders that aren't ready. After a print the check is read again
(a printed label now keeps its piece). Printing tips fold away under one line.

### 3.6 Tonight's packing (2026-12-14)

Read from Tahafi's own nights (25 Nov – 13 Dec): one big label print around 9–10 pm (30–60 labels), packing until about
1 am, goods from the supplier often taken into stock *after* that print, and labels printed for orders whose piece wasn't
there left lying until the goods came (13 Dec: 12 of 51). `/admin/orders/tonight` (`GET /api/warehouse/tonight`,
orders.read, `modules/warehouse/tonight.service.ts`) puts the night on one screen, in order:

1. **Goods in** — when stock was last received (RESTOCK / purchase receipt / import) and how many pieces; if nothing came
   in tonight and orders wait for stock, a hint that goods can be received before or after the print.
2. **Print** — CONFIRMED / PROCESSING orders (not on hold) whose label was never printed, including those whose piece
   the stock doesn't show yet (§3.5; named, "check the shelf while packing"). One button sends them all to Print labels. Unbooked ones are named (their label has no parcel
   number) with a link to book them; nothing is booked from here.
3. **Pack** — packed tonight, and every label printed earlier and not packed yet ("find it, or print again"). Since
   2026-12-19 that includes the ones whose piece the stock doesn't show, flagged "check the shelf" — the stock is often
   miscounted while the piece is here, so they are never left out of the count. A piece packed past the stock puts the
   item at the top of Stock count › Today's cycle count ("Packed more than the stock showed": stock + pieces on unpacked
   orders below zero). Nothing is corrected by itself; the count puts the stock right.
4. **Hand over** — packed and not given to the courier; given tonight.

Below: **Not in stock yet** — pieces to find and the orders (with "printed …" when a label already exists); they print
with the rest and leave this list once the goods are received. A work night runs noon to noon (store time), so 1 am is still
tonight. Read-only, optional: Orders → select → Print labels works as before. Entry points: Today's Pack step, the To
pack list, and the Orders tabs.

## 4. Data changes

Migration `20261208100000_warehouse_print_runs` — additive: tables `PrintRun`, `PrintRunItem`, CHECK constraints, an
append-only trigger. No existing row changes. Rollback = drop both tables and the function (nothing references them).

## 5. Today's Operations and the Exception Center

`/admin/orders/today`. Six stages with the existing queue counts (`/api/orders/stats`) — Confirm, Prepare & book, Pack (`toPack`: Processing orders; one-tap Packed with Undo on the list, 2026-11-20), Hand over,
Out for delivery, Returns — and an Exception Center from `GET /api/orders/exceptions`. Each exception is one server predicate;
the orders list filters `?exception=<id>` by exactly the ids the count counted (cap 2,000).

| Exception | Predicate |
| --- | --- |
| handoverOverdue | booked 24 h–7 d ago, open, no handover/receipt, courier `pending`/`in_review`/none |
| courierOnHold | open, booked, `hold` |
| courierUnknown | open, booked, `unknown` / `unknown_approval_pending` |
| deliveryConfirmOverdue | open, rider-reported delivery older than 72 h (age from `CourierStatusChange`, else booking) |
| courierSyncFailing | open, booked, `courierSyncError` set |
| cancelInCourierPanel | CANCELLED, booked, no handover/receipt, courier `pending`/`in_review`/none |
| inspectionOverdue | received > 48 h ago, not inspected |
| bookedButPacked | booked, status still pre-shipment |
| deliveredButCourierPartial / …Cancelled / WithoutCourierStatus | DELIVERED, booked, courier `partial_delivered` / `cancelled` / none |

The stages show the time-based courier exceptions; the Exception Center itself lists only `cancelInCourierPanel`, `inspectionOverdue`, the three Delivered conflicts and `bookedButPacked` (§11). `partialToReconcile` counts PARTIALLY_DELIVERED orders not yet reconciled.

Thresholds are code defaults (`DEFAULT_PARCEL_TIMING`); stuck/return-overdue keep using the StoreSetting values.

## 6. Decisions and why

- **No new order status.** Adding HANDED_OVER or splitting SHIPPED would ripple through the courier sync, cancellation rules,
  finance and both stores' history. The physical facts already exist; the gap was presentation and exceptions.
- **No automatic Steadfast cancel.** The code's Steadfast client and the public endpoint list (create, bulk, status, payments,
  return requests, balance, fraud check) have no cancel call. The exception tells staff to cancel in the panel.
- **No automatic correction of historical conflicts.** Exceptions list them with what to check; a person corrects through
  the existing commands (reconcile, receive, status change).
- **Print before log.** A failed log never blocks paper; the failure is shown.

## 7. The unified scanner (merged)

Built in `feat/unified-scanner`, merged here: scan-code resolution (Steadfast return slip and QR = tracking link, our label,
order number, a product or phone listing every matching parcel, codes linked by hand), receive-without-request in one
confirmation, item-level inspection (good / damaged / missing / wrong / other), courier money as order money for what was
kept and a return charge for the rest (never sales by default), corrections by compensating entries. Migration
`20261207100000_parcel_receipts` runs before `20261208100000_warehouse_print_runs`; both are additive. Not built: packing
verification by scan (the packing sheet's ticks are on-screen only).

## 8. Historical reconciliation (no production data changed)

Each historical group from the 2026-10-31 live audit is now an exception list, so the owner works through them in the UI:

| Audit group | Exception | Safe correction |
| --- | --- | --- |
| 9 booked but PACKED | bookedButPacked | Check Steadfast; move to SHIPPED (or the courier's final outcome) by hand |
| 3 Delivered vs courier partial | deliveredButCourierPartial | If units came back: record the item return; receive + inspect |
| 10 Delivered without courier status | deliveredWithoutCourierStatus (booked ones only) | Sync; unbooked = hand delivery, not an exception |
| 24 unknown | courierUnknown (open orders) | Look up in Steadfast; finished orders keep their outcome |
| 163 cancelled after booking | cancelInCourierPanel (where Steadfast still says pending) | Cancel in panel or receive the parcel |
| 54 partial deliveries | needsAction / PARTIAL_TO_RECONCILE | Reconcile per order (existing command) |

Read-only SQL for the owner (prod, read-only role):

```sql
SELECT 'bookedButPacked' k, count(*) FROM "Order" WHERE "deletedAt" IS NULL AND "courierConsignmentId" IS NOT NULL AND status IN ('PENDING','CONFIRMED','PROCESSING','PACKED')
UNION ALL SELECT 'deliveredButCourierPartial', count(*) FROM "Order" WHERE "deletedAt" IS NULL AND "courierConsignmentId" IS NOT NULL AND status='DELIVERED' AND "courierStatus"='partial_delivered'
UNION ALL SELECT 'cancelInCourierPanel', count(*) FROM "Order" WHERE "deletedAt" IS NULL AND "courierConsignmentId" IS NOT NULL AND status='CANCELLED' AND "handedOverAt" IS NULL AND "receivedBackAt" IS NULL AND ("courierStatus" IS NULL OR "courierStatus" IN ('pending','in_review'));
```

## 9. Owner decisions still open

1. `shippedSmsTrigger`: switch to HANDOVER (the "shipped" SMS at the dispatch scan) once staff scan every parcel out.
   Today's default BOOKING sends it before the parcel leaves.
2. Handover-late threshold (24 h) and inspection-late threshold (48 h) — code defaults; move to Settings if they differ by store.
3. Whether to print our own barcode onto variants (fill `ProductVariant.barcode`) or keep SKU as the scanned code.

## 10. Failure scenarios covered here

| # | Scenario | Behaviour | Test |
| --- | --- | --- | --- |
| 1 | Booked, not dispatched | BOOKED_WITH_US; handoverOverdue after 24 h | order-exceptions.integration |
| 2 | Printed, not packed | Print recorded; status unchanged; sheet shows print count | warehouse.integration |
| 6 | `pending` without pickup | Never treated as handed over | order-exceptions.integration |
| 7 | Unknown status | courierUnknown, priority 2 → 3 after 24 h | order-exceptions.integration |
| 8 | Courier hold | courierOnHold, priority 3 | order-exceptions.integration |
| 9 | Delivery confirmation too long | deliveryConfirmOverdue from the status log | order-exceptions.integration |
| 10 | Cancel before pickup, still booked | cancelInCourierPanel | order-exceptions.integration |
| 16 | One SKU in many orders | Pick list lists every order per line | warehouse.integration |
| 23 | Out-of-order events | Unchanged (state machine; existing tests) | courier tests on main |
| 31 | Wrong product-wise picking | Pick list per order + sheet per order to check against | warehouse.integration |
| — | Duplicate / concurrent print | One run per clientRunId | warehouse.integration |
| — | Reprint of a courier label | Needs a reason; recorded | warehouse.integration |
| — | Editing print history | Refused by trigger | warehouse.integration |

Scanning, receipt, inspection and COD scenarios (3–5, 12–14, 17–22, 25–26, 28, 30, 32–33) are covered by `parcel-receive.integration.test.ts` and `parcel-scan.integration.test.ts` (§7).

## 11. Real-life walkthrough on the demo data (2026-10-31)

A day's work done on a copy of the 2026-10-20 demo mirror (1,094 orders, 872 bookings; dates moved to today), desktop and
phone. What got in the way, and what changed:

| Found | Changed |
| --- | --- |
| A pending order's main button (and the phone list's Confirm) confirmed without the call, so the call panel went unused | Main button is **Call & confirm** and opens the call panel; the list's Confirm opens the order on it. Confirming without a call stays under Change status |
| Without scanning, "booked, not handed over" grew to 98 and meant nothing | **Rider took these** on the orders list: a dispatch batch from the selection, same checks and audit, marked "not scanned" (POST /api/parcel-scans/handover) |
| Today counted the same parcels twice (98 still with us + 101 booked-but-Packed) and put "Needs action" under Returns | Today is one list of five steps with one shortcut each (Call next, Open, Receive); zeros hidden; courier timing problems stay in their step; the Exception Center lists only facts that disagree |
| 42 partial deliveries had no count of their own | `partialToReconcile` in the Returns step |

Not changed (recommended next): the orders list renders ~500 buttons and links per page and three filter rows above it;
Home's "Needs your attention" mixes finance and site errors with order work — a staff account would land better on Today.

Second pass (doing the work, not just opening pages), 2026-10-31:

| Found | Fixed |
| --- | --- |
| **Bug (also on main):** the call panel treated every claim as a colleague's — after "Take next call" the operator's own outcome buttons were locked for 15 minutes | The panel compares the claim with the signed-in admin; the server already allowed the claimer |
| After each call the operator went back to the list for the next customer | **Next customer** button after a saved call: 3 calls = 7 taps, ~11 s on the demo |
| **Bug:** "Print both" recorded the pick list and packing sheets at once; the serializable check made one fail (409) and the pick list went unrecorded | The server retries a lost serialization race (up to 4 tries); the page sends the two one after the other |
| On a phone the scanned parcel opened below the fold | The parcel card scrolls into view after a scan |
| Partly delivered parcels (received on this page) weren't counted on Returns in; zero chips took space | "Partly delivered" chip; chips with nothing in them are hidden |

Checked end to end on the demo copy: a partial delivery received by phone moved PARTIALLY_DELIVERED → RETURNED, stock +1 once,
৳100 as a return charge (not sales), the ৳80 courier charge on the shipment, one ParcelReceipt; a second scan says it was
already received.
