-- What the New order form asks for and in which order (docs/NEW_ORDER_FORM.md). Empty: as it was.
ALTER TABLE "StoreSetting" ADD COLUMN "newOrderForm" JSONB;
