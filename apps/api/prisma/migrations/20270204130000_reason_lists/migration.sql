-- Settings > Reasons: the store's own reasons for cancelling, scheduling and so on. Additive only.
CREATE TABLE "ReasonList" (
    "list" VARCHAR(20) NOT NULL,
    "items" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReasonList_pkey" PRIMARY KEY ("list")
);
ALTER TABLE "Order" ADD COLUMN "holdReasonLabel" TEXT;
ALTER TABLE "OrderHold" ADD COLUMN "reasonLabel" TEXT;
ALTER TABLE "CheckoutLead" ADD COLUMN "reasonLabel" TEXT;
