-- A new order whose SMS carries the confirm link waits this long before anyone calls (was a fixed 120 minutes).
ALTER TABLE "StoreSetting" ADD COLUMN "confirmationLinkWaitMinutes" INTEGER NOT NULL DEFAULT 15;
