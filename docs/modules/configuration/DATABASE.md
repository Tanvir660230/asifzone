# Configuration: database

Migration `20270113100000_config_revisions` (additive, new table only):

| Column | Type | Notes |
|---|---|---|
| id | text (cuid) | PK |
| scope | varchar(40) | `store-settings` |
| entityId | varchar(64) | default `singleton` |
| changes | jsonb | `[{field, before, after}]` |
| adminId | text null | FK AdminUser, ON DELETE SET NULL |
| restoredFromId | text null | the revision this one put back |
| createdAt | timestamp(3) | default now() |

Index `(scope, entityId, createdAt)`. Verified: `prisma migrate diff` from the migrated DB to the schema is empty.
Rollback of the migration (if ever needed): `DROP TABLE "ConfigRevision"`; nothing else references it.
