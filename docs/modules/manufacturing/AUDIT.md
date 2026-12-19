# Manufacturing: audit (2026-12-18)

Scope: can Tahafi (and any store) run clothing production in the admin today? The owner's view: "Asif Zone already uses
production, but our software doesn't have it, so the work isn't happening."

## What exists (built Oct 2026, docs/MANUFACTURING.md M1–M5)

| Piece | Where | State |
|---|---|---|
| Materials (fabric, trims, packaging) as `Product kind=MATERIAL`, purchase units, rolls | `domain/manufacturing/materials.service.ts`, `MaterialRoll` | Built |
| Recipes (BOM), versioned, per-size lines, wastage % | `boms.service.ts` | Built |
| Production runs (`ProductionOrder`), planned per size × colour, a producer (`Supplier`) or in-house | `production-orders.service.ts` | Built |
| Fabric handed to the producer and back (custody, work in progress) | `material-custody.service.ts` | Built |
| Costs by category (cutting, sewing, CMT per piece, embroidery, washing, freight, …) | `production-costs.service.ts` | Built |
| Deliveries with QC (accepted / rejected / rework) into finished stock | `production-receipts.service.ts` | Built |
| Close: true cost per accepted piece, late costs, producer settlement | `production-close.service.ts` | Built |
| Attar filling (quick refill, fill-to-order) | `quick-refill.service.ts` | Built, used daily |

## Live use (read-only SQL, Asif Zone)

- 1,646 production runs, all CLOSED; 1,366 in the last 30 days.
- All of them are attar fills of four products (AZHAAR ELITE, ROYAL AMBER, SWEET LUXE, ZAYAN ELIXIR).
- 0 runs with a producer, 0 cost entries, 0 rejected pieces.
- 14 materials, 4 approved recipes, 1 roll.

**So "Asif Zone uses production" means attar filling. The clothing path has never been used on any store.**

## Why it doesn't work for Tahafi

1. **Hidden (I-6).** Production shows only when the store already has a material, recipe or run, and those are created
   inside Production. Tahafi has none, so it can never start. Fixed in W1b with a switch.
2. **Screens speak attar.** Home talks about filling, bottles and "can still make"; a tailor-shop flow (cut → sew → finish)
   has no screen of its own.
3. **No stages.** A run's status is Draft → Approved → In production → Received. There's no "how many are cut, how many
   are with the tailor, how many are finished".
4. **No karigor view.** Fabric given, pieces back and money owed exist as separate records, but there is no single
   "this tailor has X metres and is owed ৳Y" page.
5. **No link to customer orders.** Tahafi sells first and buys from YG after (always-sell). Nothing ties an order line
   to a run, so made-to-order can't be tracked.
6. **Desktop-first.** The run detail page is a wide stepper; the owner works on the phone.

## Not a gap

- Costing (moving average), journals and stock moves are owned by the existing engines; manufacturing never writes them
  itself (guard test). Any new piece must keep that rule.
- Tahafi's finance books exist (started 2026-11-27), so the manufacturing set-up (WIP, accrual accounts) can be run there.
