# Engineering decisions (ERP transformation programme)

Business decisions stay in [docs/BUSINESS_DECISIONS.md](../BUSINESS_DECISIONS.md). This file records technical decisions made
under the 2026-12-18 charter.

| ID | Date | Decision | Why |
|---|---|---|---|
| ERP-OS-1 | 2026-12-18 | Keep the modular monolith; no microservices | Layering, outbox and per-store databases already give isolation and reliability; no measured need |
| ERP-OS-2 | 2026-12-18 | Charter docs in `docs/master`, `docs/project` and `docs/modules` index and summarise the existing deep docs instead of copying them | 60+ existing docs are cited by path in source comments; copies would drift |
| ERP-OS-3 | 2026-12-18 | Configuration history = append-only field-level revisions (`ConfigRevision`); rollback is a new revision through the normal save | Research R-1 (ERPNext Version, Dataverse audit). Never rewrites history; reuses every existing validation |
| ERP-OS-4 | 2026-12-18 | Images are excluded from rollback | The settings save deletes the replaced file from disk; a restored URL would point at nothing |
| ERP-OS-5 | 2026-12-18 | Each wave is a branch from `origin/main` in its own worktree (`C:/dev/asifzone-erp-os`) with its own databases (`erpos_test`, `erpos_demo`) and ports (API 4320, web 3320) | Other sessions share the main checkout and `clothing_brand_test` |
| ERP-OS-6 | 2026-12-18 | Moving-average costing is the verified policy; no FIFO work planned | Charter Part 12 #5: verify, don't choose |
| ERP-OS-7 | 2026-12-18 | **Owner:** Tahafi delivery is ৳60 inside Dhaka and ৳120 outside (the charter's ৳60/৳60 was wrong). Live tahafi.com settings agree (60/120) | Owner reply 2026-12-18; nothing to change in code or data |
| ERP-OS-8 | 2026-12-18 | **Owner:** no second approval for purchases ("buy as much as you need"). The W4 purchase-approval threshold is dropped | Owner reply 2026-12-18 |
| ERP-OS-9 | 2026-12-18 | **Owner:** Tahafi buys finished goods today but will make its own; production is the next priority. Production is turned on by a switch (`StoreSetting.productionEnabled`) as well as by data; the switch only adds visibility and never hides a store's production records | Production was hidden on any store without production data, and the first material can only be added inside Production |
| ERP-OS-10 | 2026-12-18 | Admin feature flags (W3): catalog in `packages/shared/src/feature-flags.ts`; installation default from `ADMIN_FEATURES`, then the owner's choice in `StoreSetting.featureOverrides` (switchable flags only), then `requires`. The API resolves it (`/api/v1/admin/store-capabilities` `features`) and enforces it (`requireFeature`, 403 `FEATURE_OFF`). Off hides and refuses; nothing is deleted. Changes are recorded by the store-settings history. First switchable flag: AI assistant (chat + executing proposals; writing help in the product editor stays) | Charter: backend enforcement, disabling never destroys data, history for configuration |
