-- Stock lots with an expiry date (stock page phase 6). Additive: nothing existing changes.
CREATE TABLE "StockLot" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "expiresOn" DATE NOT NULL,
    "receivedOn" DATE NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockLot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StockLot_variantId_idx" ON "StockLot"("variantId");
CREATE INDEX "StockLot_expiresOn_idx" ON "StockLot"("expiresOn");
ALTER TABLE "StockLot" ADD CONSTRAINT "StockLot_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
