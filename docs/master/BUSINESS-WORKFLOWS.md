# Business workflows

The owning documents hold the detailed workflows. This page indexes them and notes the store-specific differences.

| Workflow | Doc | Store notes |
|---|---|---|
| Order lifecycle (Pending → Confirmed → Packed → Shipped → Delivered / Returned / Cancelled) | ORDER_STATE_MACHINE.md, ORDER_OPERATIONS.md | Phone orders are CONFIRMED at creation (D24); a cancel needs a reason (D22) |
| Confirmation calls, hold, incomplete orders | ORDER_HOLD.md, INCOMPLETE_ORDERS.md | COD PENDING > 48 h is listed, never auto-released |
| Courier booking and dispatch | COURIER_COSTS.md, ORDER_OPERATIONS.md | Steadfast live; booking only on a person's action (no auto booking) |
| Returns and exchanges | ORDER_ADJUSTMENTS.md, PAYMENT_LEDGER.md §5 | Restock only at inspection after the physical scan |
| Purchasing: Goods in / PO → GRN → supplier bill | MATERIALS_PURCHASING.md | Tahafi: a YG lot = restock + YG bill together |
| Production | MANUFACTURING.md, COST_SHEET.md | Tahafi has its own production; made-to-order is W5 |
| Stock count | STOCK_HUB.md | "This is everything I have" marks a full count |
| Month-end close | FINANCE_PHASE_4*.md, FINANCE_STATEMENTS.md | Owner approves the close |
| Settings change and rollback (new) | modules/configuration/WORKFLOW.md | Owner only (`settings.manage`) |
