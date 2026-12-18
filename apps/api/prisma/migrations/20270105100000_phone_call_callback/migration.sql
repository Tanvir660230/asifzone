-- Calls page (2026-12-09 plan, PR 1): the call-back list's "I'm calling them back" take and "Dismiss".
ALTER TABLE "PhoneCall" ADD COLUMN "callbackClaimedById" TEXT;
ALTER TABLE "PhoneCall" ADD COLUMN "callbackClaimedAt" TIMESTAMP(3);
ALTER TABLE "PhoneCall" ADD COLUMN "callbackClosedAt" TIMESTAMP(3);
ALTER TABLE "PhoneCall" ADD CONSTRAINT "PhoneCall_callbackClaimedById_fkey" FOREIGN KEY ("callbackClaimedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
