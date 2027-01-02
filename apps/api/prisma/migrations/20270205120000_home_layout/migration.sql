-- Each person's own order of the Home cards and which ones they hide. Null = the built-in Home. Additive only.
ALTER TABLE "AdminUser" ADD COLUMN "homeLayout" JSONB;
