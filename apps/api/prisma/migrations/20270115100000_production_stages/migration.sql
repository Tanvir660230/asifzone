-- CreateTable
CREATE TABLE "ProductionStage" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionStageMove" (
    "id" TEXT NOT NULL,
    "productionOrderId" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "note" VARCHAR(300),
    "actorLabel" VARCHAR(120),
    "createdByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionStageMove_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductionStage_businessId_sortOrder_idx" ON "ProductionStage"("businessId", "sortOrder");

-- CreateIndex
CREATE INDEX "ProductionStageMove_productionOrderId_createdAt_idx" ON "ProductionStageMove"("productionOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "ProductionStageMove_stageId_idx" ON "ProductionStageMove"("stageId");

-- AddForeignKey
ALTER TABLE "ProductionStage" ADD CONSTRAINT "ProductionStage_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "FinanceBusiness"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionStageMove" ADD CONSTRAINT "ProductionStageMove_productionOrderId_fkey" FOREIGN KEY ("productionOrderId") REFERENCES "ProductionOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionStageMove" ADD CONSTRAINT "ProductionStageMove_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProductionStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A stage is never deleted (its moves are history); deactivate it instead.
CREATE OR REPLACE FUNCTION mfg_production_stage_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF finance_purge_allowed() THEN RETURN COALESCE(NEW, OLD); END IF;
  RAISE EXCEPTION 'ProductionStage % is never deleted; deactivate it instead', OLD.id USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER "ProductionStage_guard" BEFORE DELETE ON "ProductionStage" FOR EACH ROW EXECUTE FUNCTION mfg_production_stage_guard();

-- Stage moves are append-only: a mistake is corrected by a negative move.
CREATE OR REPLACE FUNCTION mfg_production_stage_move_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF finance_purge_allowed() THEN RETURN COALESCE(NEW, OLD); END IF;
  RAISE EXCEPTION 'ProductionStageMove % is append-only; record a correcting move instead', OLD.id USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER "ProductionStageMove_guard" BEFORE UPDATE OR DELETE ON "ProductionStageMove" FOR EACH ROW EXECUTE FUNCTION mfg_production_stage_move_guard();

ALTER TABLE "ProductionStageMove" ADD CONSTRAINT "ProductionStageMove_quantity_nonzero" CHECK ("quantity" <> 0);
