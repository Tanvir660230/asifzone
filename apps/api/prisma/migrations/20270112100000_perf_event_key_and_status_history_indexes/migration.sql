-- Owner, 2026-12-18 (admin slow on the one-CPU server). Additive indexes only.
-- FinancialEvent: the order sync and the courier-charge projection look events up by an eventKey prefix
-- (eventKey LIKE 'order:<id>:%'). Under the database's en_US collation a btree index can't serve LIKE, so every lookup
-- read the whole table (Asif Zone: 1.5M full scans, 34.8 billion rows read). A trigram GIN index serves prefix LIKE.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "FinancialEvent_eventKey_idx" ON "FinancialEvent" USING GIN ("eventKey" gin_trgm_ops);

-- OrderStatusHistory: the metrics read "delivered / cancelled in this window" on every dashboard figure.
CREATE INDEX "OrderStatusHistory_status_createdAt_idx" ON "OrderStatusHistory"("status", "createdAt");
