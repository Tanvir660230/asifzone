# Configuration: implementation (W1)

| File | Change |
|---|---|
| `apps/api/prisma/schema.prisma`, migration `20270113100000_config_revisions` | `ConfigRevision` model + `AdminUser.configRevisions` back-relation |
| `apps/api/src/domain/config/config-revisions.ts` | `diffConfig`, `toConfigValue`, `recordConfigRevision`, `listConfigRevisions`, `getConfigRevision` |
| `apps/api/src/modules/settings/settings.service.ts` | `updateSettings(input, actor)` snapshots before/after inside the transaction and records the revision; `restoreSettingsRevision`; `NOT_RESTORABLE_SETTINGS` |
| `apps/api/src/modules/settings/settings.controller.ts`, `settings.routes.ts` | `GET /api/settings/history`, `POST /api/settings/history/:id/restore` (settings.manage); audit `settings.restore` |
| `apps/api/src/domain/auth/admin-routes.snapshot.txt`, `authorization.integration.test.ts` | Two new routes classified OWNER-only |
| `apps/web/lib/api/settings.ts` | `listSettingsHistory`, `restoreSettingsRevision` |
| `apps/web/lib/admin/settings-fields.ts` | Field labels, pane links and value formatting |
| `apps/web/components/admin/settings/history-pane.tsx` | The history list, preview dialog, put back, load more, loading/empty/error |
| `apps/web/app/admin/(shell)/settings/page.tsx` | `?pane=history` tab; a normal save refreshes the history; a put-back reloads the form |
| `apps/web/lib/admin/settings-map.ts` | "Settings history" in the settings list (Team group) |
