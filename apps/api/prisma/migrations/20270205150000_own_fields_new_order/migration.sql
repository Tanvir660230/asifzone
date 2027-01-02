-- Own fields, part 2 (docs/OWN_FIELDS.md): whether New order asks for a field, and whether the packing sheet shows it.
ALTER TABLE "OwnField" ADD COLUMN "newOrder" VARCHAR(4) NOT NULL DEFAULT 'no';
ALTER TABLE "OwnField" ADD COLUMN "onPacking" BOOLEAN NOT NULL DEFAULT false;
