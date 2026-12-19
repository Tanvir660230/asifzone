# Next tasks

1. Open the PR for W1 (`feat/erp-os-config-history`). Merge when CI is green. Production deploy waits for the owner.
2. W2: put the same history on delivery zones, SMS settings, catalog settings, automation rules and finance business settings
   (`recordConfigRevision` with a new scope each; one history list with a scope filter).
3. W3: admin-controlled feature flags (DB row overrides the `ADMIN_FEATURES` default; dependency checks; history through W1).

## Waiting on the owner
- Tahafi delivery fee: is it ৳60 inside and ৳60 outside Dhaka? (I-2)
- W4 thresholds: above what purchase amount should a second person approve?
- W5: walk through Tahafi's made-to-order steps (order → cutting → stitching → finished) before modelling it.
- Earlier open items: one purchase path (Goods in vs PO→GRN); moving Stock check off the old `StockCount`.
