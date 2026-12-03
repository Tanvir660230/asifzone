-- Ad signal programme (docs/superpowers/plans/2026-12-04-ad-signal-programme.md): the ad click behind each storefront
-- order, and a log of the real-outcome events reported to Meta, TikTok and Google.
CREATE TABLE "OrderAttribution" (
    "orderId" TEXT NOT NULL,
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
    "adConsent" BOOLEAN NOT NULL DEFAULT false,
    "identityScrubbedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderAttribution_pkey" PRIMARY KEY ("orderId")
);

CREATE INDEX "OrderAttribution_createdAt_idx" ON "OrderAttribution"("createdAt");

ALTER TABLE "OrderAttribution" ADD CONSTRAINT "OrderAttribution_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AdSignal" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "value" DECIMAL(14,2),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdSignal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdSignal_orderId_platform_kind_key" ON "AdSignal"("orderId", "platform", "kind");
CREATE INDEX "AdSignal_createdAt_idx" ON "AdSignal"("createdAt");
CREATE INDEX "AdSignal_platform_status_idx" ON "AdSignal"("platform", "status");
