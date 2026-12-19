# Test report

## 2026-12-18: W1 configuration history (`feat/erp-os-config-history`)

Environment: Windows, Postgres 17 (shared server, max 100 connections), no local Redis. Own databases `erpos_test` (migrated + seeded)
and `erpos_demo` (copy of the demo mirror). API :4320, web `next build` + `next start` :3320.

| Suite | Result |
|---|---|
| New unit + integration (config revisions, settings history) | 12/12 PASS, run twice |
| Role matrix + route snapshot (`authorization.integration.test.ts`) | 20/20 PASS |
| Full API suite, first run | 3,167 / 3,205 PASS. All 38 failures came from `too many clients already`: other sessions held 88 of the 100 Postgres connections while my dev API also held some |
| Rerun of the 24 failing files after stopping my own API and web (47 connections in use) | 328 / 330 PASS. 0 connection errors. The 2 failures are `lib/queue.integration.test.ts` (BullMQ retention), which time out without Redis; queue and jobs code is untouched |
| Web architecture + lib/admin unit | 80/80 PASS |
| Web typecheck (`tsc --noEmit`), eslint on changed files | clean |
| Playwright desktop + mobile: `admin-settings-history`, `admin-settings-panes`, `admin-phone-clipping` | 9 PASS, 1 skipped by design |
| Visual review, 1366 px and 375 px (list + preview dialog) | 2 issues found and fixed (duplicate heading; Put back button wrapping on phone). No horizontal overflow |

Not run locally: the Redis-backed queue tests (CI runs them).
