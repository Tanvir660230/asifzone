-- Scheduled orders: the day the customer wants the order (a hold with a date; holdUntil is the send morning).
ALTER TABLE "Order" ADD COLUMN "holdDeliverOn" DATE;
ALTER TABLE "OrderHold" ADD COLUMN "deliverOn" DATE;
