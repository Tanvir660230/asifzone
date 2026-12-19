-- ERP OS W5: production progress per size. Additive: a stage move may name the run line (size/colour) it counts.
ALTER TABLE "ProductionStageMove" ADD COLUMN "lineId" TEXT;
CREATE INDEX "ProductionStageMove_lineId_idx" ON "ProductionStageMove"("lineId");
ALTER TABLE "ProductionStageMove" ADD CONSTRAINT "ProductionStageMove_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "ProductionOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
