# Regression checks

What to run after a change, and what each run protects. Local runs need the API on a test database with live
providers off (`e2e/global-setup.ts` refuses otherwise). On Windows run the e2e against `next build` + `next start`:
under `next dev` the developer badge covers the Orders tab and first-visit compiles time out.

| Change touches | Run | Protects |
|---|---|---|
| Any admin UI | `pnpm --filter web test` | Navigation manifest, style-drift ratchet, status registry, font sizes |
| Any admin UI | `npx tsc --noEmit -p apps/web`, `pnpm --filter web lint` | Types, lint |
| Shared recipe, primitive or token | `playwright test admin-phone-clipping admin-mobile-shell admin-field-states admin-touch-targets admin-jump-chips` | Nothing cut off on a phone, phone shell, field look, 44 px touch areas with no stolen taps |
| Shared recipe, primitive or token | Storefront check in all three themes (`default`, `nasihamart`, `tahafi`) | `default` stays pixel-identical |
| Orders | `playwright test admin-orders admin-order-confirmation admin-orders-quick` | The 5-step order flow |
| Pricing, stock, payments, finance | `pnpm --filter api test` (from `/c/...`, uppercase drive) | Journal balance, period locks, costing, reconciliation |
| Roles or routes | `authorization.integration.test.ts` | Role matrix, route snapshot |

## Log

| Date | Branch | Result |
|---|---|---|
| 2026-12-26 | `feat/erp-ux-fields` | Web unit 496/496. tsc clean. eslint clean on changed files. Phone e2e (clipping, shell) 7/7 and field look 2/2 on a production build. API suite not run (no API change). Visual snapshots not re-baselined |
| 2026-12-26 | `feat/erp-ux-fields` (touch targets) | Web unit 496/496. tsc clean. Phone e2e 9/9 on a production build (clipping, shell, field look, touch targets). Tap check on 16 pages: 0 stolen taps, 0 rows that wobble. Order e2e not run: they write orders, and the only local API belongs to another work session |
| 2026-12-26 | `feat/erp-ux-fields` (jump chips, Account mapping) | Web unit 496/496. tsc clean. `next build` lint clean. Browser tests 12/12 (8 phone-only tests skip on laptop by design) |
| 2026-12-26 | `feat/erp-ux-fields` (Page sections chips, Books health check filter) | tsc clean. `next build` lint clean. Browser tests 16/16 on a production build (8 phone-only tests skip on laptop). Web unit 496/496 |
| 2026-12-26 | `feat/erp-ux-fields` (Activity log search) | API suite on a separate local test database: 3,451 of 3,453; the 2 failures are `queue.integration.test.ts`, which needs Redis and Redis was not running. Finance file 25/25 with the new search test. Web unit 496/496, tsc clean (web and api). Browser tests `admin-jump-chips` 8/8 against the branch's own API |
| 2026-12-26 | `feat/erp-ux-fields` (Product fields search, statement filters on a phone, order card chip spacing) | Web unit 496/496, tsc clean. Browser tests 20/20 on a production build against the branch's own API and a seeded database (8 phone-only tests skip on laptop). The seeded database has orders, which exposed a touch overlap on the order card that the earlier database did not: fixed |
| 2026-12-26 | `feat/erp-ux-fields` (cash-flow statement says where the closing money is) | All finance API tests 490/490 (46 files), api tsc clean. Web unit 496/496. Browser tests 20/20. The line was looked at on a phone with figures filled into the real response, because the test database's books are not opened |
