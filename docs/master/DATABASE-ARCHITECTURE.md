# Database architecture

- PostgreSQL 17, through Prisma 5.22. One database per store. 241 models; the schema is `apps/api/prisma/schema.prisma`.
- **Migrations are additive.** A new table or a nullable/defaulted column, never a destructive rewrite of history.
  Folder names are timestamps (`2027MMDDhhmmss_name`) so that branches merge in order.
- **Ledgers are append-only**: stock hub journals, the payment ledger, finance journals and `AuditLog`. Corrections are new
  rows (reversal / VOIDED), never edits.
- **Single sources of truth**: [SSOT_REGISTRY.md](../SSOT_REGISTRY.md) has one row per business fact. The legacy StoreSetting
  shipping and tax columns are mirrors of TaxSetting / ShippingZone (`pricingConfigDrift` checks they agree).
- **Money**: `Decimal(10,2)` for amounts and `Decimal(10,4)` for rates; a store's currency is locked once orders exist.
- **Configuration history** (W1): `ConfigRevision(scope, entityId, changes JSON[{field,before,after}], adminId,
  restoredFromId, createdAt)`, indexed on `(scope, entityId, createdAt)`. Rows are never updated or deleted.

## Safety

- Tests run on their own database (`apps/api/.env.test`). `test-guard.ts` refuses unfiltered deletes.
- The API's database guard refuses a demo copy that isn't marked `store.environment='demo'`.
- Production is read only through the read-only `claude_ro` role. Writes go through the app.
- Never use a test or dev database as Prisma's `--shadow-database-url` (it wipes it).
