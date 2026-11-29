-- Staff-entered orders: where the customer said they saw the shop (ORDER_HEARD_FROM). Nullable, no backfill.
ALTER TABLE "Order" ADD COLUMN "heardFrom" TEXT;
