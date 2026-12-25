-- Parcels still out after a few days are called before they come back (Calls > Parcels). Additive only.
ALTER TABLE "Order" ADD COLUMN "parcelCheckAt" TIMESTAMP(3),
ADD COLUMN "parcelCheckResult" TEXT,
ADD COLUMN "parcelCheckNextAt" TIMESTAMP(3);

ALTER TABLE "StoreSetting" ADD COLUMN "parcelCheckDays" INTEGER NOT NULL DEFAULT 3;
