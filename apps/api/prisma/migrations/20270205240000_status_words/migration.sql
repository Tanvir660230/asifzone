-- What the store's own people call each order status (docs/STATUS_NAMES.md). Empty: the built-in names.
ALTER TABLE "StoreSetting" ADD COLUMN "orderStatusWords" JSONB;
