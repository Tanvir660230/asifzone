-- Browser softphone (IP Call BD): per-staff line and the call log.
ALTER TABLE "AdminUser" ADD COLUMN "sipExtension" TEXT, ADD COLUMN "sipPassword" TEXT;

CREATE TABLE "PhoneCall" (
    "id" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "orderId" TEXT,
    "adminId" TEXT,
    "result" TEXT NOT NULL DEFAULT 'RINGING',
    "sipCode" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "durationSec" INTEGER,
    CONSTRAINT "PhoneCall_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PhoneCall_orderId_startedAt_idx" ON "PhoneCall"("orderId", "startedAt");
CREATE INDEX "PhoneCall_adminId_startedAt_idx" ON "PhoneCall"("adminId", "startedAt");
CREATE INDEX "PhoneCall_startedAt_idx" ON "PhoneCall"("startedAt");
CREATE INDEX "PhoneCall_phone_idx" ON "PhoneCall"("phone");

ALTER TABLE "PhoneCall" ADD CONSTRAINT "PhoneCall_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PhoneCall" ADD CONSTRAINT "PhoneCall_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
