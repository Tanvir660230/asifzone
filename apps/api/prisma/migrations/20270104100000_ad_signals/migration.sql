-- CreateEnum
CREATE TYPE "AdConsent" AS ENUM ('GRANTED', 'DENIED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AdPlatform" AS ENUM ('META', 'TIKTOK', 'GOOGLE');

-- CreateEnum
CREATE TYPE "AdSignalKind" AS ENUM ('DELIVERED');

-- CreateEnum
CREATE TYPE "AdSignalStatus" AS ENUM ('SENT', 'SKIPPED', 'FAILED');

-- CreateTable
CREATE TABLE "OrderAttribution" (
    "orderId" TEXT NOT NULL,
    "consent" "AdConsent" NOT NULL DEFAULT 'UNKNOWN',
    "fbp" TEXT,
    "fbc" TEXT,
    "ttp" TEXT,
    "ttclid" TEXT,
    "gclid" TEXT,
    "gbraid" TEXT,
    "wbraid" TEXT,
    "visitorId" TEXT,
    "clientIp" TEXT,
    "userAgent" TEXT,
    "identityScrubbedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderAttribution_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "AdSignal" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "kind" "AdSignalKind" NOT NULL,
    "status" "AdSignalStatus" NOT NULL,
    "test" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "value" DECIMAL(14,2),
    "occurredAt" TIMESTAMP(3),
    "providerRef" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdSignal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderAttribution_createdAt_idx" ON "OrderAttribution"("createdAt");

-- CreateIndex
CREATE INDEX "AdSignal_createdAt_idx" ON "AdSignal"("createdAt");

-- CreateIndex
CREATE INDEX "AdSignal_platform_status_idx" ON "AdSignal"("platform", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AdSignal_orderId_platform_kind_key" ON "AdSignal"("orderId", "platform", "kind");

-- AddForeignKey
ALTER TABLE "OrderAttribution" ADD CONSTRAINT "OrderAttribution_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdSignal" ADD CONSTRAINT "AdSignal_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

