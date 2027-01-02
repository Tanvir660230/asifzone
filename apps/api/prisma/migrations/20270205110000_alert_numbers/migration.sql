-- When the store warns staff, set by the store (each was fixed in code at the default given here). Additive only.
ALTER TABLE "StoreSetting" ADD COLUMN "codPendingHours" INTEGER NOT NULL DEFAULT 48,
ADD COLUMN "duplicateOrderHours" INTEGER NOT NULL DEFAULT 48,
ADD COLUMN "courierUnpaidDays" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN "exchangeItemBackDays" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN "reorderWithinDays" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN "runOutDays" INTEGER NOT NULL DEFAULT 7;
