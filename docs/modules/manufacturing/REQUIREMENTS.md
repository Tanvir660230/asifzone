# Manufacturing: plan for clothing production (W5)

Owner, 2026-12-18: "We buy finished goods for now, but we want to make our own, so we need a production system."
Audit: [AUDIT.md](AUDIT.md). The engine exists. The work is to make it reachable, fit a tailor shop, and work on a phone.

## Phases

| Phase | What the owner gets | New data | State |
|---|---|---|---|
| P0 (W1b, built) | Settings › Orders & delivery › Production: "We make our own products" switch. Production appears under Stock & buying. Turning it off only hides it | `StoreSetting.productionEnabled` | BUILT (#285) |
| P1 | **Start a run from the phone**: pick the design, type pieces per size × colour, choose who makes it (in-house or a karigor/factory), rate per piece, fabric needed (from the recipe or typed). Production home shows open runs first, attar tools only where the store fills | none (existing tables) | BUILT |
| P2 | **Stages**: Cutting → Sewing → Finishing (names editable, data not code). Tap "20 moved to Sewing". Each run shows how many are at each stage; QC stays at delivery | `ProductionStage` (config), `ProductionStageMove` (append-only) | BUILT |
| P3 | **Karigor account**: one page per tailor or factory with fabric given / returned / still with them, pieces delivered, money owed = pieces × rate − paid, and a Pay button through the existing payables | none (reads custody, receipts, cost entries) | BUILT |
| P4 | **Made-to-order**: on an order line, "Make it" adds it to an open run or starts one; the order shows "Being made", then "Made — ready to pack" once enough pieces are accepted (first come, first served). Stock reservation is unchanged | `ProductionDemand` (released, never deleted) | BUILT |
| P5 | **Cost per piece**: true cost from the closed run beside the selling price on the product (cost sheet already exists) | none | COVERED: Price & profit reads each size's average cost, which run deliveries set |

Rules every phase keeps:
- Stock, value and journals only through the existing engines (manufacturing guard test).
- Nothing is deleted; reversals are new rows.
- No automatic courier booking or customer messages from production.
- Phone first (375px), loading / empty / error states.

## Questions for the owner

1. **Who makes the clothes?** Your own karigor in your workshop, an outside tailor/factory you give work to, or both?
2. **How are they paid?** Per piece, monthly salary, or a contract price per piece?
3. **Who buys the fabric?** You buy it (by gauge or metre, or by the roll) and hand it over, or the tailor/factory brings it?
4. **When do you make?** In batches for stock first, after a customer orders (made-to-order), or both?
5. **First product?** Which design will be made first (Panjabi, jacket, …)? It becomes the first recipe and the test run.

Owner 2026-12-18: keep building without waiting. Everything is built to fit every answer: in-house or a tailor/factory, per-piece rate or none, fabric issued or brought by the producer, batch or made to order.

## Progress per size (ERP OS W5, follow-up)

- **Optional.** The *Move here* window gets a **Size** picker when a run has more than one size/colour line. **All sizes** keeps the batch count, as before.
- A move that names a size is checked within that size: no more than planned for the size, and no more than the size had at the stage before. The run-level checks still apply.
- Once any move names a size, Progress shows a **By size** grid: pieces of each size at each stage. Moves saved for the whole run are counted in the run totals only, with a note.
- Data: additive `ProductionStageMove.lineId` (migration `20270121100000_production_stage_sizes`). Moves stay append-only. Nothing touches stock or the books.
- Tests: `production-stages.integration.test.ts` (per-size case); e2e `admin-production-run.spec.ts` (two sizes, the first moved on its own).
