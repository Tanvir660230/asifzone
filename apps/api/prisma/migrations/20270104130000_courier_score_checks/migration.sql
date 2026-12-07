-- The Courier record card (2026-12-08): everything Steadfast's fraud_check/score answers, and every check kept by phone.
-- IF NOT EXISTS: a database once synced with `prisma db push` (a dev or test one) already has these.
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "deliveryReturnRate" DOUBLE PRECISION;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "deliveryDoubtfulReports" BOOLEAN;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "deliveryFraudCategories" JSONB;

CREATE TABLE IF NOT EXISTS "CourierScoreCheck" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "successRate" DOUBLE PRECISION,
    "cancellationRate" DOUBLE PRECISION,
    "returnRate" DOUBLE PRECISION,
    "deliveredCount" INTEGER,
    "cancelledCount" INTEGER,
    "totalParcels" INTEGER NOT NULL DEFAULT 0,
    "volumeRange" TEXT,
    "fraudReports" INTEGER NOT NULL DEFAULT 0,
    "doubtfulReports" BOOLEAN NOT NULL DEFAULT false,
    "fraudCategories" JSONB,
    "source" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierScoreCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CourierScoreCheck_phone_checkedAt_idx" ON "CourierScoreCheck"("phone", "checkedAt");
