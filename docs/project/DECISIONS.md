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
