-- Goods in (receive a supplier's delivery by counting it): a count session of kind RECEIPT carries the supplier and the
-- supplier's reference; each line what was asked for and the price per piece.
ALTER TABLE "StockCountSession" ADD COLUMN "supplierName" TEXT;
ALTER TABLE "StockCountSession" ADD COLUMN "reference" TEXT;
ALTER TABLE "StockCountSessionLine" ADD COLUMN "ordered" INTEGER;
ALTER TABLE "StockCountSessionLine" ADD COLUMN "unitCost" DECIMAL(18,4);
CREATE INDEX "StockCountSession_kind_status_idx" ON "StockCountSession"("kind", "status");
