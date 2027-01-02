-- Own fields, part 3 (docs/OWN_FIELDS.md): whether the invoice shows a field. Off for every field there already is.
ALTER TABLE "OwnField" ADD COLUMN "onInvoice" BOOLEAN NOT NULL DEFAULT false;
