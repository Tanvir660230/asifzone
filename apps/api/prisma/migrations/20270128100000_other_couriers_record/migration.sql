-- Other couriers' parcels for a phone (Pathao, Paperfly, CarryBee) beside Steadfast's own record. Additive, nullable.
ALTER TABLE "CourierScoreCheck" ADD COLUMN "otherCouriers" JSONB;
ALTER TABLE "Customer" ADD COLUMN "deliveryOtherCouriers" JSONB;
