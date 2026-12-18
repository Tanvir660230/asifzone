-- Finance › Ads: utm_campaign tags linked to a campaign by hand, beside its platform id and name.
ALTER TABLE "AdCampaign" ADD COLUMN "utmTags" TEXT[] DEFAULT ARRAY[]::TEXT[];
