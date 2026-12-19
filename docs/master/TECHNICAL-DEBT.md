# Technical debt

| Item | Evidence | Impact | Plan |
|---|---|---|---|
| Settings changes had no before/after | audit row = method + path only | Mistakes couldn't be traced or undone | W1 fixes store settings; W2 the rest |
| Feature flags only through env (`ADMIN_FEATURES`) | `apps/web/lib/admin/features.ts` | A redeploy is needed to switch a module | RESOLVED in W3: the owner switches in Settings; env stays the installation default |
| Two purchase paths (Goods in vs PO→GRN) | project_erp_v2 notes | Purchases recorded two ways | Owner decision pending |
| Stock check still reads old `StockCount` | project_erp_v2 notes | Two count models | Owner decision pending |
| Large single-file pages (Customers, New order) | ERP v2 wave 7 | Hard to change safely | Refactor when next touched |
| Storefront home page weight | SYSTEM_IMPROVEMENTS (536 KB HTML) | Slower phones | Slim card shape |
| Shared local test DB `clothing_brand_test` has a failed migration | project_erp_v2 notes | Some local e2e can't run | Use per-branch DBs (this branch: `erpos_test`) |
| Windows: supertest ephemeral port exhaustion (EADDRINUSE) in long suites | 2026-12-18 run | Flaky local failures only; CI unaffected | Rerun after ports free |
