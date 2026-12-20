-- A second automatic confirmation call after no reply (additive).
ALTER TABLE "AutoConfirmCall" ADD COLUMN "retriedAt" TIMESTAMP(3);
