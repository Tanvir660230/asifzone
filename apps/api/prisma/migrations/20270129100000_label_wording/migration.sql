-- The shop's own words for product names on shipping labels (Settings › Label names). Additive: empty means labels print names as before.
ALTER TABLE "StoreSetting" ADD COLUMN "labelWording" JSONB;
