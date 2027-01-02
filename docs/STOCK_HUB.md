# Stock hub — Bought · Filled · Counted

Status: **specification 2026-10-22** (owner conversation of that day; plan `docs/superpowers/plans/2026-10-22-stock-hub.md`).
One admin page, `/admin/stock`, where the owner records every purchase, every bottle fill and every count. Everything
else — stock, cost, money, packaging and what the website sells — follows on its own.

## 1. What the owner does

| Action | When | What is entered |
|---|---|---|
| **Bought** | Anything arrives: oil, empty bottles, boxes, stickers, poly, caps | Items, quantity, the line total paid, extras (transport, customs…), paid from (an account or "Owner's own money") |
| **Filled** | Attar bottles are filled for waiting orders | Fragrance, size, how many |
| **Counted** | Any physical count | What is on the shelf; when short, a reason (damaged, lost, sample) |

Nothing is typed over. Once stock costing is live, the product form no longer edits stock — it points here.

## 2. What the system does

- **Bought** → a goods receipt, a supplier bill matched to it and its payment (owner's own money is booked as capital
  first). Extras are spread over the lines by value, so the average cost includes transport.
- **Filled** → the existing quick refill: oil, bottle, box and sticker leave stock at their average cost, filled bottles
  come in at that exact cost; a fill the materials can't cover is refused with what is short.
- **Counted** → expected on the shelf = stock + units on orders not yet packed — PENDING…PROCESSING, booked with the courier or not (they are still on
  the shelf). A difference is booked at the average cost as DAMAGED / LOST (loss) or ADJUSTMENT (found, count fix).
- **Website availability** for fill-to-order products (§3), refreshed after every purchase, fill, count and order.
- **Packaging per parcel**, when a parcel leaves: one black poly on every parcel (a packing rule; the material leaves
  stock into packaging cost). Bubble poly is cut from a roll, so it is tracked as a roll (Finance › Stock check: open a
  roll, finish it with the parcels it wrapped), not per parcel.
- **Sale costs**: every order line takes its cost from the moving average. A fill-to-order bottle sold while its variant
  has no average takes its **recipe's standard cost** (§3) — the line is costed (`INVENTORY_PROVISIONAL`),
  recognised at delivery like any sale, and the fill settles the difference. Since 2026-10-26 also when unvalued bottles
  are on hand (one back from a cancelled order): before, the next sale took it at no cost and raised a missing cost each
  time (ZAYAN, 41 lines in October).
- **Stock alerts settle on a count**: a gain, a fill-less bottle or a receipt without a cost stops alerting once the item
  is counted again after it (each alert's own advice; the count sets stock and value to the shelf), as does an entry
  undone with §10.
- **Low-stock warnings**: days left from the last 30 days' use; low at 10 days or less, or when a fill-to-order
  product can make 10 or fewer.

## 3. Fill to order (attar)

`Product.fillToOrder = true` (attar only; every other product and all of Nasihamart stay `false`, unchanged).
Filled bottles are rarely held: a bottle is filled from bulk oil + an empty bottle + a box + a sticker when orders
come. So a fill-to-order variant's **stock = filled bottles**, and it may go **negative** (ordered, not yet filled).

```
need per unit   = qtyPerUnit × (1 + wastage% / 100)                      (each line of the approved recipe)
free material   = material stock − Σ over variants with stock < 0 of (−stock × need per unit)
makeable(v)     = min over v's recipe lines of ⌊ free material / need per unit ⌋     (no approved recipe → 0)
website sells   = max(0, stock) + makeable(v)
```

Example: Azhaar 650 ml, 6 ml per bottle, 166 empty 6 ml bottles → 108 can be sold. Ten unfilled orders (stock −10)
reserve 60 ml → 98. A material shared by several fragrances (the 12 ml bottle) is counted in full for each of them on
the website; checkout locks the materials, so the last bottle is sold exactly once. Without an approved recipe a
fill-to-order product sells only filled bottles — never unlimited. The engine is `packages/shared/src/engines/fill-capacity.ts`.

**Cost of a bottle sold before it is filled.** When the variant has no average yet (nothing of it ever valued), the
exit cost is the recipe's standard cost:

```
standard cost   = Σ over the approved recipe's lines (supplied by the business) of
                  qtyPerUnit × (1 + wastage% / 100) × the material's moving average     (rounded once, half to even)
```

(no average for some material → no cost, as before: `NONE` and a missing-cost note at delivery). The order line carries
it (`INVENTORY_PROVISIONAL`) and the costing deficit is an **unbooked** layer at that cost (`costing.service` header):
nothing is posted when it is sold, the cost of goods is booked at delivery from the line, and the fill that covers the
units posts only *actual − standard* to 5150 (0 when prices haven't moved). A cancel before the fill nets the layer at
the same cost with nothing posted. The inventory account check reads `ledger = valuation + in-transit − unbooked deficit`
(the bottles' cost is on the way to the customer while their materials are still on the shelf).

The same holds after the first fill, the normal attar path: **every** unit a fill-to-order variant sells beyond its
filled bottles is an unbooked layer, at the variant's moving average once it has one (else the recipe cost, else no
cost). Bottles that are filled leave as any sale does; an order of 3 with 1 filled bottle is 1 ordinary exit + 2
unbooked. So 5150 moves only by *actual − provisional* at the fill, and a month end between sale and fill shifts no
profit. Ordinary products (and their oversells) keep booked provisional deficits.

### Filled as one entry, bottles owed, and the attar trace (inventory recovery phase 3, 2026-10-24)

**Filled** (`POST /stock/fills`, `manufacturing.approve`, `Idempotency-Key`) is a stock hub entry of kind `FILL`, like
Bought and Counted. `/quick-refills` runs through the same code (`domain/stock/fill.service.ts`).

- **Checked before anything is written** (409, nothing written):
  - the size has an approved recipe (`NO_RECIPE` — unconfigured, so it can't be filled; nothing is invented);
  - every material named as used or wasted is in that recipe (`FILL_MATERIAL_NOT_IN_RECIPE`);
  - stock holds what the fill takes (`FILL_SHORT`, each short material with needed / in stock). What the fill takes is the
    recipe's need (as the production order plans it), or `used` when given, plus `wasted`.
- **Once.** A double tap waits (`STOCK_ENTRY_IN_PROGRESS`); a replay returns the fill (200); the same key for a different
  fill is refused (`IDEMPOTENCY_KEY_REUSED`). A failure part-way (`FILL_STOPPED`) keeps what was done; sending the same
  form again resumes at that step. The issue replays by its request key, usage is absolute, the receipt is posted once
  and the order is found by its notes marker, so a retry never takes oil or bottles twice.
- **Waste** (`wasted` + `wasteReason`, required): issued on top of the bottles' material and declared as scrap. It leaves
  stock and stays in the bottles' cost (normal loss). The reason is kept on the production order.
- **The record**: date, who, bottles, each material used and wasted with its value, cost and cost per bottle.

**Bottles owed and which orders are ready** (`fill-status.service.ts`, derived — no table):

```
on the shelf (filled) = max(0, stock + waiting)    waiting = units on orders not yet given to the courier
owed (to fill)        = max(0, −stock)
```

Filled bottles go to the waiting orders oldest first. Each line reads `READY`, `PARTLY_FILLED` (k of n) or
`AWAITING_FILL`. Shown on the order page (`GET /api/orders/:id/fill-status`) and in the trace.

**The trace** (`GET /stock/items/:id/trace`, `inventory.read`; costs only with `costing.read`) gives one size's whole
picture:
- filled on the shelf, on orders, owed, can make;
- the recipe (or `recipeMissing`), with each material's stock and average and its recent purchases;
- the waiting orders with their readiness;
- every fill (materials used and wasted, cost per bottle, who and when);
- the last 90 days (sold, back from cancellations, returned, filled, count corrections);
- the valuation and any open "stock without a cost".

Costing is a moving average, so a bottle is traced to the materials of its fill and to those materials' recent
purchases, not to one purchase lot.

The stock page shows **Raw materials** (stock unit ml, l, g, kg) and **Packaging** (pieces, rolls…) as separate groups.
Which group a material is in is read from its stock unit (`materialRole`), so there is no setting per material.

## 4. Go-live order

A one-off script (`apps/api/scripts/finance/asif-zone-stock-golive.ts`) reads a **fresh count taken on go-live day**
from a JSON file (`--counts`, shape: `asif-zone-stock-golive.counts.example.json`, which holds the 2026-10-22 figures;
the file is validated strictly and a count more than a day old is refused). Dry run first, then `--apply`; each step
finds before it creates, so a second `--apply` writes nothing.

1. **Materials** (kind MATERIAL, SKUs `MAT-OIL-AZHAR/ROYAL/SWEET/ZAYAN` in `ml`, `MAT-BTL-6`, `MAT-BTL-12`, `MAT-BOX`,
   `MAT-STICKER`, `MAT-POLY-BLACK`, `MAT-POLY-BUBBLE` in `pcs`), each set to the count (an unvalued adjustment made
   once per variant — the cutover values it).
2. **Recipes** per attar product, one line set per size: 6 ml = oil 6 + bottle 6 ml 1 + box 1 + sticker 1; 12 ml =
   oil 12 + bottle 12 ml 1 + box 1 + sticker 1; wastage 0; supplied by the business; approved. A variant whose size
   isn't 6ml / 12ml stops the run.
3. **Attar**: `fillToOrder = true`; each variant's stock = filled bottles counted − units on orders not yet booked with
   the courier (negative = ordered, not filled). Caps keep their per-colour stock; the website total + caps on unbooked
   orders is compared with the counted caps, and a difference stops `--apply` unless `--accept-caps-difference`.
   Open orders not yet in the books (not delivered, not paid online) whose lines carry no cost, or the old typed
   catalog cost (attar at ৳610), get today's cost as the checkout records it (`CATALOG`; attar: its recipe cost at the
   counted rates). Their delivery is then costed, and the cutover counts them as on the way to customers.
   **Attar ordered and not filled** needs nothing special: the cutover starts each such variant's deficit at its recipe
   cost (from the batch's approved material costs), unbooked, so those bottles count once in the true-up (on the way to
   customers, not again as materials) and their fill posts only the difference. The run prints how many units are
   waiting to be filled.
4. **Valuation cutover**: materials at the counted rates, attar at recipe cost (bottles ordered and not filled: an
   unbooked deficit at recipe cost), caps at the owner's cost (KNOWN), any other tracked variant at its cost price
   (ESTIMATED) or MISSING (acknowledged). True-up = valuation + in-transit − unfilled at recipe cost − the inventory
   account; it all goes to the opening-balance correction (3900, "Stock counted <date> for go-live"), so no profit
   changes. Costing switches on.
   The pre-go-live adjustments' "stock without a value" notes are closed as valued by the cutover.
5. **Packaging**: black poly ×1 per parcel on every parcel (a packing rule, from now on). Bubble poly: one roll is
   opened on go-live day if the count has a roll and none is open.
6. **Product cache** cleared and the attar products' read model refreshed; the script prints what the website sells per
   attar variant (filled + can be made).
7. **Finance checks** (read only, not recorded as runs). `--apply` exits non-zero if any `inventory.*` check isn't
   MATCHED.

### Rehearsal (2026-10-23, copy of `stock_qa` = production 2026-10-20 + the 2026-10-22 count correction)

Example counts file (0 filled bottles), `--accept-caps-difference` (website 45 + 2 waiting vs 43 counted):

| | ৳ |
|---|---:|
| Inventory account (1610) before | 2,13,739.29 |
| Valuation (materials 1,26,512.50 incl. polys + caps 45 × 587) | 1,52,927.50 |
| In-transit (open orders at cost; +13,676 from 174 lines given today's cost) | 64,306.00 |
| Unfilled attar at recipe cost (68 units, unbooked deficit) | −25,180.00 |
| True-up → 3900 opening-balance correction (5150: 0) | −21,685.79 |
| 1610 after = valuation + in-transit − unfilled | 1,92,053.50 |

The true-up is the 2026-10-22 count's pipeline already holding the unfilled attar (−25,180: their materials are counted
too), plus caps on the website above the count (+1,174), the polys now held as stock (+2,336) and the sticker rate in
whole paisa (−15.74). Every inventory check MATCHED; the two pre-existing differences of that copy
(`commerce.receivables`, `cost.completeness`) were there before. A second `--apply` changed no table (pg_stat
insert/update/delete counters identical). October: 5100 208,243.00 and 5150 0 before and after the go-live. Then a new
order of one Azhaar 6 ml (stock −21 → −22) was costed at its recipe cost ৳328.50 (`INVENTORY_PROVISIONAL`, unbooked
deficit 22 at 328.50); filling all 22 left 5150 at 0; delivering it booked 5100 +328.50 once, no missing-cost note;
every inventory check MATCHED after each step. Website after go-live: Azhaar 6 ml 71, 12 ml 35; Royal 6 ml 145, 12 ml
98; Sweet 6 ml 37, 12 ml 18; Zayan 6 ml 120, 12 ml 60 (all made, none filled).

## 5. API and safeguards

All under `/api/v1/finance`. Bought, Counted and Filled need an `Idempotency-Key` header; the same key replays (200), a different
request under it is refused (409 `IDEMPOTENCY_KEY_REUSED`).

| Route | Permission | Notes |
|---|---|---|
| `GET /stock` | `inventory.read` | The overview; values and average costs only with `costing.read` |
| `GET /stock/purchases?limit=` | `purchasing.read` | Recent purchases; amounts and unit costs only with `costing.read`; payment status read live |
| `GET /stock/purchases/:id` | `purchasing.read` | One purchase: `complete`, `pendingStep` |
| `POST /stock/purchases` | `purchasing.receive` (+ `purchasing.approve`, `ap.manage`, `finance.transact`; + `finance.sensitive` for the owner's own money) | 201 / 200 replay |
| `POST /stock/purchases/:id/finish` | as above | Completes a purchase stuck mid-way, optionally from another account while nothing has been paid (`PAID_FROM_LOCKED` otherwise) |
| `POST /stock/counts` | `inventory.adjust` | 201 / 200 replay |
| `POST /stock/fills` | `manufacturing.approve` | 201 / 200 replay; resumable (§3, phase 3) |
| `GET /stock/items/:id/trace` | `inventory.read` | One item's trace; costs only with `costing.read` |

- **Checked before anything is written** (409, nothing written): the date is in open books (`BEFORE_OPENING_DATE`,
  `PERIOD_CLOSED`, `PERIOD_SOFT_CLOSED`), the supplier isn't on hold (`SUPPLIER_ON_HOLD`), a cash box or wallet holds
  what is still to be paid (`INSUFFICIENT_FUNDS`; a bank may go overdrawn, as in treasury). Amounts: each at most
  1,000,000,000, a purchase at most 10,000,000,000.
- **Owner's own money** passes only through his "<owner> — own money" cash account (made the first time), never another
  cash box, and needs `finance.sensitive` like `POST /equity/owner/money`.
- **Leases are fenced**: each claim gets a token; every save, completion and release is conditional on it and renews the
  lease. A request that outlived its lease stops with 409 `STOCK_ENTRY_LEASE_LOST`. The receipt and bill stamps
  (`stock-purchase:<key>:receipt|invoice`) are unique in the database among receipts not reversed and bills not voided.
- **Counts** are kept with what should have been on the shelf (`StockCount.siteStock` = stock + units waiting unpacked)
  and their count line (`StockCount.sourceId`), so Finance → Stock check shows the true difference and a retry never
  records a count twice.

## 6. Go-live on Asif Zone

Run it off-peak; checkout does **not** need to be paused. Each variant's stock is set in one transaction under its row lock
(the lock every sale takes), with the units waiting on unbooked orders read inside it, so an order placed meanwhile is
counted exactly once; the cutover locks every stock-tracked variant while it posts, so checkouts wait a few seconds.

1. **Merge and deploy** the stock hub (the normal deploy; it runs the migrations).
2. **Count the shelf** that day (waiting attar orders may stay unfilled: they are held at recipe cost) and write
   the counts file from `apps/api/scripts/finance/asif-zone-stock-golive.counts.example.json` (every number, plus
   `countedOn` = today). Copy it to the server, e.g. `scp counts.json root@187.77.137.12:/tmp/counts.json`.
3. On the server:

   ```bash
   cd /opt/asifzone
   bash docker/backup.sh                                       # database + uploads backup first
   docker build -f apps/api/Dockerfile --target build -t asifzone-api-tools .   # tools image of the deployed code
   docker compose -f docker/docker-compose.yml --env-file docker/.env exec -T api env > /tmp/api.env
   NET=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' $(docker compose -f docker/docker-compose.yml --env-file docker/.env ps -q api))
   GOLIVE="docker run --rm --env-file /tmp/api.env --network $NET -w /repo/apps/api -v /tmp/counts.json:/tmp/counts.json asifzone-api-tools npx tsx scripts/finance/asif-zone-stock-golive.ts --as <owner admin email> --counts /tmp/counts.json"
   $GOLIVE                                  # dry run: read every number (and how many attar units wait to be filled)
   $GOLIVE --apply --expect-trueup <the projected true-up the dry run printed>
                                            # add --accept-caps-difference only if the dry run asks and the numbers are right
   $GOLIVE --apply                          # must print "nothing to write (already live)"
   rm /tmp/api.env
   ```

4. **Check**: the run ends with every `inventory.*` check MATCHED (exit code 0); Finance › Reconciliation shows the
   same; `/admin/stock` shows the materials and what each attar can make; the shop sells attar up to that number.

`--apply` refuses to run without `--expect-trueup` matching the true-up it projects (within ৳1): a mistyped count shows
up there as a figure nobody expected. Every count is printed next to the site's current figure for that item.

If `--apply` stops half way (an error is printed), fix the cause and run it again: each step finds what an earlier run
made. Stock is set once per item: if the counts file differs from what an earlier run already set, the run lists the
differences and stops unless `--keep-earlier-counts` (correct those items under Stock › Counted after go-live). Once the cutover has posted, stock is no longer set from the file — later counts go through Stock › Counted.

## 7. The smart stock page (2026-10-24)

Owner request: the page should say what to do, work clearly on a phone, and still read well with many more products.
Plan: `docs/superpowers/plans/2026-10-24-stock-smart.md`. The actions keep one name everywhere — **Received goods**
(was Bought), **Filled bottles** (was Filled), **Count** (was Counted); the API and test ids are unchanged.

### Today (`GET /stock/today`, `inventory.read`)

Only what needs doing, each with its one action (`stock-today.service.ts`, worked out on each read):

| Task | When | Action |
|---|---|---|
| Fill N bottles for M orders | a fill-to-order size owes bottles; names a material that can't cover them | **Mark filled** (one form for every size) |
| Bottles that couldn't be filled | a booking's auto-fill was refused (below) | — (fill them; it clears itself) |
| Reorder N items | a bought item is low or out, or must be ordered within 3 days to arrive in time | **Review** → by supplier → **Record purchase** |
| This week's count | cycle count: by 30-day use value, the top 80% every 7 days, the next 15% every 30, the rest every 90; at most 8 | **Start** (one item a screen) |
| Approve a loss | a staff count loss waits (below) | **Review** → Approve / Reject |

Nothing to do reads "All caught up". A store with no fill-to-order products (Nasihamart) never shows the fill task.

### The stock list (`GET /stock/items?status=&group=&q=&cursor=&limit=`, `inventory.read`)

Every item with a status — `NEEDS_FILL` (bottles owed), `OUT` (none to sell while it is used or on orders), `LOW`,
`OK`, `EMPTY` (none left, no use in 30 days and no orders: a size not stocked any more, not an emergency) — what it can
still sell, the recipe material that runs out first, and for a bought item the reorder suggestion:

```
suggested = max(0, ⌈used per day × (days to arrive + days of stock to keep)⌉ − available)
order by  = today + max(0, ⌊available ÷ used per day⌋ − days to arrive)
```

A material's available stock leaves out what owed bottles will take. Search, filters, sorting (by what needs doing, then
SKU) and cursor paging are on the server; 1,500 items page in well under 800 ms. Counts per status honour the search and
kind, not the status. An item's settings (`PUT /stock/items/:id/settings`, `inventory.adjust`; `StockItemSetting`) are
its usual supplier, days to arrive (default 3) and days of stock to keep (default 30). Received goods prefilled from the
reorder list shows the unit price paid last time per line and asks for a check (never blocks) above +20%.

### Bottles filled at courier booking (owner decision 2026-10-24)

An attar parcel is only booked once its bottles are filled, so booking with Steadfast — one order or bulk — records the
fill of the bottles still owed for it, worked out before it leaves the shelf (filled bottles go to waiting orders oldest
first, so filled bottles on the shelf are used first). It runs through `recordFill` (§3, phase 3) with the key
`auto-fill:<order>:<consignment>:<variant>:<units>` (one per booking, so a re-booked order fills again). It never fails a booking: a refused fill is kept as a
`StockAutoFillFailure` with its key and shown on Today with **Try again** (`POST /stock/auto-fill-failures/:id/retry`, `manufacturing.approve`), which sends the same fill. One refused before writing (no recipe, a material short) drops off once the size owes no bottles; one that stopped after writing (materials may be issued) stays until Try again finishes it. Mark filled re-reads what each size owes when it saves, so bottles a booking already recorded are not filled twice. Nothing happens before
stock costing is live. A parcel marked shipped without a Steadfast booking is not filled automatically.

### Count losses wait for the owner (owner decision 2026-10-24)

A loss counted by someone without `inventory.approve` (owner only) worth at least `FinanceBusiness.countLossApprovalThreshold`
(default ৳1,000; at the average cost, else the cost price; an item with neither counts as over) is not booked: the count
is kept and a `StockCountApproval` waits (`GET /stock/approvals`, `POST /stock/approvals/:id/decision`). Approving applies
the difference recorded at the count — once — through the ordinary adjustment; rejecting moves nothing. The owner's own
counts and every gain are booked at once, as before. While a loss waits, that item can't be counted again (409 `COUNT_PENDING_APPROVAL`): its stock hasn't moved yet, so the same shortfall would be booked twice. An average cost of 0 (unvalued stock) counts as unknown.

### Navigation

Inventory in the sidebar: **Stock**, **Stock levels** (movements, write-offs) and **Production**, whose pages — Overview,
Production orders, Bills of materials, Materials — are tabs on it.

### The page's top: stock at a glance (2026-12-26)

`GET /stock/glance?days=14` (`inventory.read`; every figure about cost needs `costing.read`, else null) —
`domain/stock/stock-glance.service.ts`. Finished goods only: oil in ml and stickers don't add up to pieces.

- **In stock now** = on the shelf = free to sell + kept for orders not packed yet.
- **Worth at cost**: the books' value once costing is live; before that each product's cost price (`basis: COST_PRICE`), and
  pieces with no cost price are counted and said. **Sells for** = today's prices. The list's worth column follows the same rule.
- **Where all your goods are**: shelf, packed, with the courier (Shipped), coming back (the Orders "Coming back" queue).
  Each piece is in exactly one. Pieces not back after the store's follow-up days are said below, with their cost.
- **Every size**: product × size, coloured by the list's own status. A tap opens the item.
- **Day by day**: last night + in − sold + back ± count = left (free to sell). Sold = ordered, less cancelled before it left;
  back = parcels received back. Sent is what left with the courier and is not part of the sum.
- **Needs attention** counts by the list's status (days to arrive), so the tile and the list agree.
- Home shows the first figures. Product labels › **Returned** loads one sticker per piece that came back in the last 1, 3 or
  7 days, at most what the shelf holds: a returned packet is torn open, so its old sticker is gone.

## 8. How it's stocked (2026-10-25)

Each product says how it is stocked — on its page (Pricing & Inventory › How it's stocked), `GET|PUT
/api/v1/finance/stock/products/:id/stocking` (`inventory.read` / `inventory.adjust`), `stocking.service.ts`:

| Mode | Means | Guard |
|---|---|---|
| Ready stock | sold from the shelf (`fillToOrder` off) | leaving fill-to-order needs no bottles owed; the selling rule resets to TRACKED |
| Filled to order | `fillToOrder` on — stock = filled bottles, selling rule applies (§3) | needs stock tracking; without an approved recipe it warns and sells only filled bottles |
| Material | `kind = MATERIAL`, inactive, unpublished, in the hidden materials category, with its stock unit | only a product never ordered and without a recipe; a material stays one |

Only the setting changes — no stock, movement or valuation is written; the change is in the audit log with its reason.
Materials' row actions open this page's sheets directly: `/admin/stock?bought=<variant>` and `?count=<variant>`.

## 9. Production home and purchase units (2026-10-25)

**Production home** (`/admin/manufacturing/home`, the first tab of Inventory › Production; `GET
/api/v1/finance/stock/production-home`, `production-home.service.ts`):

- Four actions: **Bought** (`/admin/stock?bought=new`), **Filled** (`?fill=1`), **Recipes**, **Price & profit**.
- **Needs you:** bottles owed, a filled-to-order product with no approved recipe, materials the stock hub marks low.
- **Can still make:** for every size with an approved recipe (the latest version, business-supplied lines), ⌊stock ÷
  (qty per unit × (1 + wastage))⌋ for each material; the smallest wins and its material is shown as *runs out first*.
  Each size is worked out on its own (sizes share oil and boxes), against stock now — a planning figure; the shop's
  fill capacity (§3) also sets aside what owed orders claim.
- **Recent fills:** the last completed Filled entries with their production order number.

**Purchase units** (`MaterialPurchaseUnit`; Materials › Edit › *You buy it as*): one label = a factor of stock units
(1 litre = 1000 ml, 1 dozen = 12 pcs, 1 tola = 11.6638 ml, ≤ 4 decimals). Received goods offers them beside the
quantity and records `round(quantity × factor)` stock units; the price per stock unit follows from the total paid. The
bill check counts a line in the unit it was bought in. Stock, counts and costs stay in the stock unit.

## 10. Undoing a mistaken stock entry (2026-10-25)

A hand-made entry (restock, adjustment, import, damaged, lost) that was wrong is undone **exactly**: Inventory › Stock
levels › Movements › **Undo** (owner only, `inventory.approve`; `POST /api/inventory/movements/:id/reverse`,
`reverseStockMovement` in `inventory.service.ts`).

- The correction is a new movement: the opposite units, the same reason (so the same account), linked to the original
  (`StockMovement.reversesMovementId`, unique — at most one correction per entry; a correction is never itself undone).
  The original stays in the history, marked *Undone*.
- In the books it moves back **exactly what the entry booked** (costing's `REVERSAL` basis / `EXACT` outflow), not today's
  average — a mistaken +200 that booked a ৳1,17,400 gain to 5210 is cancelled to the paisa. If units were sold or the
  average moved since, the difference between what leaves the valuation and what the entry booked is a cost adjustment
  (5150).
- Refused: when the units are no longer there (sold or used since — count the item instead); for an order, return,
  purchase, fill or production movement (undo it through its own document); for an entry from before stock costing went
  live (its value never reached the books — the go-live count replaced it). When the item was counted again since, the
  owner must confirm the count didn't already correct it.
- The pair is left out of the stock alerts and the "without a value" exceptions; the original's open exception is
  acknowledged with the correction named. A stock entry's journal can no longer be reversed on its own from the journal
  screen (`JOURNAL_OWNED_BY_STOCK`) — that would split the stock's value from the books.

- **Booked on the entry's own day** (2026-10-26): the correction's valuation and journal take the date of the entry it
  undoes (`MovementToValue.bookOn`, `correctionBookingDay` in `inventory.service.ts`), so a mistake and its correction
  cancel on one day — never a gain one day and a loss the next (the 24/25 Oct attar case). When that month is closed or
  soft-closed the correction is booked today, like any late correction. The stock movement itself is dated now.
- **Why the 24 Oct mistake can't recur:** once costing is live a tracked item's stock never rises by hand (Inventory ›
  Adjust, the product form and the assistant all refuse it, `STOCK_VIA_HUB`), and a count that finds more comes in without a
  value (no income) — guarded by `inventory-controls.integration.test.ts`. Stock and value rise only by Bought or Filled.

## 11. A product's kit (2026-10-25)

Product › Pricing & Inventory › **What goes out with one sale** (`GET /api/v1/finance/stock/products/:id/kit`,
`kit.service.ts`): per size, everything one sale takes, read from the owner's own records — the latest approved recipe's
materials (or the item itself when it is bought ready), the packing rules for a one-item parcel, and rolls in use. Each
part shows what is in stock, how many sales that covers, days left at the last 30 days' use, its cost in one sale (only
when costing knows an average — never guessed) and the last purchase (date, unit cost). The part that runs out first
decides how many more sales the stock covers. **Bought** and **Count** open the Stock page's sheets for that part; the
recipe and the packing rules are changed on their own pages.

## 12. Correcting what stock on hand is worth (2026-10-27)

For a value the books took wrongly at go-live — items valued at an old price (the B caps at ৳587 when the batch cost
৳476.77), or units held with no value at all (a hand entry, a cancelled never-costed sale) — that no purchase document can
carry because the purchase is already in the books (the owner's capital). `POST /api/v1/finance/stock/value-corrections`
(`costing.adjust`, commit owner-only: `finance.sensitive`; `stock-value-correction.service.ts`):

- Body `{ reason, lines: [{ variantId, unitCost }], commit }`. `commit: false` previews per item: units held, how many had
  no value, the value before and after, the change — nothing written. A commit needs an Idempotency-Key; the same key
  replays.
- Every held unit — valued or not — is set to the unit cost (costing `SET_UNIT_COST`: one REVALUATION entry per item;
  unvalued units become valued). Units issued short are left alone.
- The change is booked Dr/Cr inventory against **opening balance equity (3900)** through `inventory.valued`
  (`counterKey: equity.opening_balance`): a go-live value put right, not a sale — no order line is re-costed and profit
  doesn't move. The next sale takes the corrected average.

## 13. Received goods modes and Production (blueprint P1.4, P1.8)

- **Two modes, one flow (Q7 = A, Q-F).** With inventory costing live, Received goods records the receipt into the
  valuation and books (full mode). Before costing is live it runs in **simple mode**: the stock rises (RESTOCK) and, unless
  unticked, the catalog cost is updated from what was paid; the money is a pending record on the entry, nothing is booked.
  Both modes run the duplicate-purchase warning (P0.3) and appear on Stock › Purchases.
- **Owner's own money (Q14 = B).** A purchase paid from the owner's pocket is either *owed back* (a liability with one
  line per purchase or expense; Money › Owner & partners › Repay owner pays chosen lines and links the repayment) or
  *capital*.
- **Production** is one page, Stock › Production (`/admin/manufacturing/home`): what can still be made, what needs you,
  recent fills and, below, production runs in progress, producers and planned vs final (the former Overview — its old URL
  redirects). Shown only to admins with permission on stores with production capability (Q-G).
- **Bubble rolls** stay under Stock › More › Stock check (owner).

## 14. Bought to order (2026-11-21)

Tahafi's jackets are fetched from the supplier (YG Fashion) after they sell, and the owner wants every size always on sale.
Until now that meant stock counting off (D5), so nothing — purchases, goods receipts, the supplier's balance, reorder —
could work for them. A **stock-tracked product sold from the shelf** may now take the same selling rule fill to order has
(`Product.stockPolicy`, set in Stock › item › Selling rule, or with **Always in stock** in the product form › Pricing ›
Inventory, which switches between Keep selling and Stop at zero):

| Rule | Shop | Stock |
|---|---|---|
| Stop at zero (TRACKED, default) | sold out at zero | never below zero |
| Keep selling (UNLIMITED) | never sold out | below zero = sold, not yet bought ("owed") |
| A few extra (BACKORDER) | sells the shelf + N per size | at most −N |

- One rule for the whole product; refused for untracked products and materials. One exception per size (2026-12-25), set in
  Product › Show as sold out › By size: **Sell what’s left**, for a size that is not made again. It sells the shelf, shows
  sold out at zero and comes back on sale by itself when a return or a count adds a piece (`ProductVariant.stockPolicy =
  TRACKED`). The buying plan never buys it for demand. “Sold out” still hides a size whatever its stock.
- What is owed is a costing deficit: an order exit beyond valued stock is unbooked at the moving average, or — never valued
  yet — at the owner's cost price (variant, else product: the supplier price). The goods receipt that covers it posts
  actual − provisional, so the books match without anyone entering a correction.
- A count may find fewer on the shelf than orders are waiting for (its floor is −waiting), like fill to order.
- Reorder and "lasts N days" treat it as any bought item; the shop treats it as unlimited.
- One predicate: shared `sellsPastShelf` / `boughtToOrder`, database twin `SELLS_PAST_SHELF_WHERE` (fill-capacity.service).
  Plan: docs/superpowers/plans/2026-11-21-bought-to-order.md. Tests: bought-to-order.integration.test.ts.

## 15. Goods in — a delivery counted in (2026-12-15)

Owner: "supplier theke mal ashle count korte parbo, modify korte parbo, stock jevabe count kori shevabe, then final
label print". Stock › Goods in (`/admin/stock/goods-in`, also "Goods came" on Stock and the Goods in tab).

- A goods in is a `StockCountSession` of kind `RECEIPT` (`supplierName`, `reference`; lines carry `ordered` and
  `unitCost`). Counting is the stock-count screen and its routes (taps once by id, offline queue, two phones, scan, by
  size / by product); the figure beside a size is **Asked** (how many were asked for), never the books, and there is
  no blind mode or recount prompt.
- Everything stays editable until Done: counts, the asked-for figure, the price per piece (shown from the last goods in,
  else the catalog cost, until typed). Stock and money change only at Done.
- Done (`POST /api/v1/finance/stock/goods-in/:id/finish`, purchasing.receive; the bill also needs ap.manage):
  - costing not live (Tahafi): a RESTOCK per size keyed to the goods in (source `GoodsIn`), catalog cost set from the
    price, and — when ticked — a posted supplier bill with one EXPENSE line per product and price on the inventory
    account (the way YG lots were entered by hand);
  - costing live (Asif Zone, Nasihamart): a posted direct goods receipt (good accepted, damaged rejected) and, when
    ticked, its bill matched line by line. Every size that came needs a price.
  - damaged pieces never go into stock and are never billed. Retry-safe: FINALIZING lock, steps saved on the session,
    `goods-in:<id>:<step>` evidence on the receipt and bill.
- After Done the page shows what came against the list (short / extra / damaged), the bill, and **Print N stickers**,
  which opens Product labels with exactly the good pieces (`PRODUCT_LABEL_SELECTION_KEY`).
- Goods in sessions are kept out of the stock-count list, Today's open counts and the "being counted" marks; the count's
  Final and Correct refuse them. Not yet: fixing a goods in after Done (use a stock count / the bill for now).
- Code: `domain/stock/goods-in.service.ts`, tests `goods-in.integration.test.ts`; web `components/admin/stock/goods-in/*`
  and the `receipt` words in `count/count-words.ts`.
