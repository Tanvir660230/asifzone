-- Take next call: a new order goes before older ones for this many minutes (0 = oldest first).
ALTER TABLE "StoreSetting" ADD COLUMN "confirmationFreshMinutes" INTEGER NOT NULL DEFAULT 60;
