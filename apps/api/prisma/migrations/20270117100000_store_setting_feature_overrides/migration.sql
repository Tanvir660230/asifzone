-- ERP OS W3: the owner's on/off choices for switchable admin features (feature id -> boolean). Empty = installation defaults.
ALTER TABLE "StoreSetting" ADD COLUMN "featureOverrides" JSONB NOT NULL DEFAULT '{}';
