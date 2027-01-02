-- When a purchase asks for the unit count printed on the bill (packages/shared bill-check.ts). Additive only.
ALTER TABLE "StoreSetting" ADD COLUMN "billUnitsCheck" TEXT NOT NULL DEFAULT 'SEVERAL';
