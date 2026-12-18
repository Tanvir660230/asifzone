-- ERP OS W1b: show Production before any production data (visibility only).
ALTER TABLE "StoreSetting" ADD COLUMN "productionEnabled" BOOLEAN NOT NULL DEFAULT false;
