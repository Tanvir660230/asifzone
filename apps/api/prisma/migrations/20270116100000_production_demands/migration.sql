-- CreateTable
CREATE TABLE "ProductionDemand" (
    "id" TEXT NOT NULL,
    "productionOrderId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "actorLabel" VARCHAR(120),
    "createdByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedReason" VARCHAR(300),

    CONSTRAINT "ProductionDemand_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductionDemand_productionOrderId_releasedAt_idx" ON "ProductionDemand"("productionOrderId", "releasedAt");

-- CreateIndex
CREATE INDEX "ProductionDemand_orderId_idx" ON "ProductionDemand"("orderId");

-- CreateIndex
CREATE INDEX "ProductionDemand_orderItemId_idx" ON "ProductionDemand"("orderItemId");

-- AddForeignKey
ALTER TABLE "ProductionDemand" ADD CONSTRAINT "ProductionDemand_productionOrderId_fkey" FOREIGN KEY ("productionOrderId") REFERENCES "ProductionOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One live demand per order line; a released one stays as history.
CREATE UNIQUE INDEX "ProductionDemand_live_item_key" ON "ProductionDemand"("orderItemId") WHERE "releasedAt" IS NULL;
ALTER TABLE "ProductionDemand" ADD CONSTRAINT "ProductionDemand_quantity_positive" CHECK ("quantity" > 0);

-- Never deleted: released instead (history of what was made for whom).
CREATE OR REPLACE FUNCTION mfg_production_demand_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF finance_purge_allowed() THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ProductionDemand % is never deleted; release it instead', OLD.id USING ERRCODE = 'P0001'; END IF;
  IF OLD."releasedAt" IS NOT NULL THEN RAISE EXCEPTION 'ProductionDemand % is released and final', OLD.id USING ERRCODE = 'P0001'; END IF;
  IF (NEW."productionOrderId", NEW."orderItemId", NEW."quantity") IS DISTINCT FROM (OLD."productionOrderId", OLD."orderItemId", OLD."quantity") THEN
    RAISE EXCEPTION 'ProductionDemand % only changes by being released', OLD.id USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "ProductionDemand_guard" BEFORE UPDATE OR DELETE ON "ProductionDemand" FOR EACH ROW EXECUTE FUNCTION mfg_production_demand_guard();
