# Architecture

**Decision (ERP-OS-1, 2026-12-18): keep the modular monolith.** The target layering is already written down in
[TARGET_ARCHITECTURE.md](../TARGET_ARCHITECTURE.md), and most of it is in place. This page summarises it for the ERP programme.
It does not repeat that file.

## Layers (apps/api)

| Layer | Folder | Rule |
|---|---|---|
| HTTP | `src/modules/<area>/*.routes.ts`, `*.controller.ts` | Validation (zod from `@clothing-brand/shared`), `requireAdmin` + `requirePermission`, no business rules |
| Application services | `src/modules/<area>/*.service.ts` | Orchestrate one use case in one transaction |
| Domain (sources of truth) | `src/domain/<context>` | Pricing, stock, orders, payments, finance, manufacturing, config. Other code reads facts only through these |
| Side effects | `src/domain/outbox` + consumers | Written in the business transaction, delivered after commit, idempotent |
| Jobs | `src/jobs` (BullMQ, namespaced per installation) | Retries, locks, no business truth written outside domain services |
| Providers | `src/providers` | Steadfast, payment gateways, SMS, Meta. `LIVE_PROVIDERS=off` blocks every outbound call outside production |

## Cross-cutting

- **Business isolation**: one database, one Redis prefix and one `INSTALL_ID` per store. Tokens are bound to the installation.
- **Configuration**: typed settings rows (StoreSetting, TaxSetting, ShippingZone, …) with zod schemas in `packages/shared`.
  From W1, every store-settings save writes a `ConfigRevision` row (before/after per changed field). See
  [modules/configuration/ARCHITECTURE.md](../modules/configuration/ARCHITECTURE.md).
- **Audit**: a generic audit middleware records every admin write. Specific routes record richer rows (`auditHandled`).
- **Authorization**: permissions are checked on the backend. `authorization.integration.test.ts` holds the full route × role
  matrix and the route snapshot, so a new route can't ship without being classified.

## Web (apps/web)

Next.js App Router. The storefront is mostly server-rendered with per-brand tokens. The admin is a client shell with TanStack
Query; the menu comes from the navigation manifest (`lib/admin/navigation`). Guards in `tests/architecture/*` enforce menu shape,
style drift, query invalidation, button links and the colour steps.
