-- Incomplete orders: the courier score of the lead's phone (docs/INCOMPLETE_ORDERS.md).
ALTER TABLE "CheckoutLead" ADD COLUMN "deliverySuccessRate" DOUBLE PRECISION;
ALTER TABLE "CheckoutLead" ADD COLUMN "deliveryCancellationRate" DOUBLE PRECISION;
ALTER TABLE "CheckoutLead" ADD COLUMN "deliveryVolumeRange" TEXT;
ALTER TABLE "CheckoutLead" ADD COLUMN "deliveryFraudReports" INTEGER;
ALTER TABLE "CheckoutLead" ADD COLUMN "deliveryScoreCheckedAt" TIMESTAMP(3);
ALTER TABLE "CheckoutLead" ADD COLUMN "dueNotifiedAt" TIMESTAMP(3);
