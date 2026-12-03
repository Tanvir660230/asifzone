-- Stock count sessions: a draft count counted over time on a phone, made final by the owner or a manager.
-- CreateTable
CREATE TABLE "StockCountSession" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CUSTOM',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "blind" BOOLEAN NOT NULL DEFAULT true,
    "correctsId" TEXT,
    "unknownItems" JSONB,
    "createdById" TEXT,
    "finalizedById" TEXT,
    "finalizedAt" TIMESTAMP(3),
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockCountSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockCountSessionLine" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "good" INTEGER NOT NULL DEFAULT 0,
    "damaged" INTEGER NOT NULL DEFAULT 0,
    "counted" BOOLEAN NOT NULL DEFAULT false,
    "expectedAtCount" INTEGER,
    "countedAt" TIMESTAMP(3),
    "countedByIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reason" TEXT,
    "note" TEXT,
    "location" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockCountSessionLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockCountOp" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "delta" INTEGER,
    "setTo" INTEGER,
    "adminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockCountOp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockCountSession_status_updatedAt_idx" ON "StockCountSession"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "StockCountSessionLine_variantId_idx" ON "StockCountSessionLine"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "StockCountSessionLine_sessionId_variantId_key" ON "StockCountSessionLine"("sessionId", "variantId");

-- CreateIndex
CREATE INDEX "StockCountOp_sessionId_createdAt_idx" ON "StockCountOp"("sessionId", "createdAt");

-- AddForeignKey
ALTER TABLE "StockCountSession" ADD CONSTRAINT "StockCountSession_correctsId_fkey" FOREIGN KEY ("correctsId") REFERENCES "StockCountSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountSession" ADD CONSTRAINT "StockCountSession_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountSession" ADD CONSTRAINT "StockCountSession_finalizedById_fkey" FOREIGN KEY ("finalizedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountSessionLine" ADD CONSTRAINT "StockCountSessionLine_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "StockCountSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountSessionLine" ADD CONSTRAINT "StockCountSessionLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountOp" ADD CONSTRAINT "StockCountOp_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "StockCountSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

