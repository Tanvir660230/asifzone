-- A review the owner keeps out of headline quotes (landing-page highlight, homepage cards) while it stays in the list.
ALTER TABLE "ProductReview" ADD COLUMN "canFeature" BOOLEAN NOT NULL DEFAULT true;
