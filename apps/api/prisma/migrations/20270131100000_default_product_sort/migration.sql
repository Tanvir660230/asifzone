-- The order a category (and the "All products" page) opens in: newest (default, as before) or best_selling. Additive.
ALTER TABLE "StoreSetting" ADD COLUMN "defaultProductSort" TEXT NOT NULL DEFAULT 'newest';
