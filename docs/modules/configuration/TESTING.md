# Configuration: testing (W1)

| Test | What it proves | Result |
|---|---|---|
| `domain/config/config-revisions.test.ts` (5) | Only changed fields; money compared by value; null = missing; clearing recorded; JSON conversion | PASS |
| `modules/settings/settings-history.integration.test.ts` (7) | Real DB: revision with admin; no-op save records nothing; paging; put back restores StoreSetting **and** TaxSetting and is enforced on a fresh read; original revision untouched; audit row; images refused (409 NOTHING_TO_RESTORE); invalid old value refused (409 RESTORE_INVALID) with nothing written; STAFF 403 / anonymous 401 | PASS (run twice) |
| `domain/auth/authorization.integration.test.ts` (20) | Route snapshot + every route × role: the new routes are OWNER-only | PASS |
| Other `modules/settings/*` + `domain/config/*` suites | No regression in settings, zones, integrations, commerce settings, isolation guards | PASS |
| `e2e/admin-settings-history.spec.ts` (desktop + mobile) | Save tagline → listed with old/new → preview "Now X" → Put back → "Restored" on top, original kept → form shows the original after reload | PASS |
| `e2e/admin-settings-panes.spec.ts`, `admin-phone-clipping.spec.ts` | Existing panes unaffected; nothing cut off at 375 px on any admin page | PASS (1 skipped by design) |
| Web `tests/architecture` + `lib/admin` (80) | Menu shape, style drift, query invalidation | PASS |
| Visual: desktop 1366 and phone 375, list and dialog | Layout, wrapping, no horizontal overflow (scrollWidth − innerWidth = −10) | Reviewed; duplicate heading and wrapping button fixed |
