-- Print settings that follow the admin (per device) and the shop default per print page.
ALTER TABLE "AdminUser" ADD COLUMN "printPreferences" JSONB;
ALTER TABLE "StoreSetting" ADD COLUMN "printDefaults" JSONB;
