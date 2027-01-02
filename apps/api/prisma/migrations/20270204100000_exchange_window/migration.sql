-- How many days after delivery staff accept an exchange, set by the store (was fixed in code: 3 and 7). Additive only.
ALTER TABLE "StoreSetting" ADD COLUMN "exchangeDaysCustomer" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN "exchangeDaysOurs" INTEGER NOT NULL DEFAULT 7;
