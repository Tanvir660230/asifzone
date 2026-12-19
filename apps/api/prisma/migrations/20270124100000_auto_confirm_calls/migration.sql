-- Automatic confirmation calls (IP Call BD Voice Call API). Additive only.
CREATE TABLE "AutoConfirmCall" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "dtmf" VARCHAR(8),
    "outcome" VARCHAR(20),
    "providerStatus" VARCHAR(40),
    "providerId" VARCHAR(40),
    "error" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resultAt" TIMESTAMP(3),
    CONSTRAINT "AutoConfirmCall_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AutoConfirmCall_orderId_key" ON "AutoConfirmCall"("orderId");
CREATE INDEX "AutoConfirmCall_requestedAt_idx" ON "AutoConfirmCall"("requestedAt");
ALTER TABLE "AutoConfirmCall" ADD CONSTRAINT "AutoConfirmCall_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
