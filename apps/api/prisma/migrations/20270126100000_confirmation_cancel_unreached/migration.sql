-- Confirmation calls: what happens after the last unanswered call. false (default) = the order goes to Escalated calls
-- for an owner or manager, as before; true = an unpaid, unbooked order is cancelled by itself. Additive.
ALTER TABLE "StoreSetting" ADD COLUMN "confirmationCancelUnreached" BOOLEAN NOT NULL DEFAULT false;
