-- Browser softphone: when the "we called you" SMS went out after an unanswered call (one per order per day).
ALTER TABLE "PhoneCall" ADD COLUMN "smsSentAt" TIMESTAMP(3);
