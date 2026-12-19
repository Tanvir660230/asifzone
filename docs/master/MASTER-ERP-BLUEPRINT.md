# Master ERP blueprint

Status: **living document**. Started 2026-12-18 by the ERP transformation charter. The charter is the owner's brief; this
file is the engineering answer to it, based on what the repository actually contains.

## 1. Where the system really is (verified 2026-12-18 at `origin/main` 3dc29cee)

This is not a greenfield ERP. It is a mature, production commerce and operations platform that already runs three stores.

| Fact | Value | How verified |
|---|---|---|
| Shape | pnpm + turbo monorepo: `apps/web` (Next.js 15, React 19), `apps/api` (Express, Prisma 5.22, Postgres), `packages/shared`, `packages/ui-tokens` | `package.json`, `CLAUDE.md` |
| Data model | 241 Prisma models, 225 migrations (additive history) | `grep -c "^model "`, `ls prisma/migrations` |
| API | 47 route modules under `apps/api/src/modules`, 17 domain packages under `apps/api/src/domain` | `ls` |
| Admin UI | 141 admin pages | `git ls-files 'apps/web/app/admin/**/page.tsx'` |
| Tests | 346 API test files (Vitest, real Postgres), 55 web unit files, 49 Playwright specs | `git ls-files` |
| Stores | Asif Zone, Nasihamart, Tahafi: one codebase, one database and one deployment each (`STORE_THEME`, `INSTALL_ID`) | `docs/STORE_DEPLOYMENT.md`, D17–D21 |
| Deploy | CI builds images; the VPS pulls them; each store's deploy needs an approval | `.github/workflows/ci.yml`, `docs/DEPLOYMENT.md` |

The detailed map is [docs/MASTER_SYSTEM_INVENTORY.md](../MASTER_SYSTEM_INVENTORY.md) (1,244 lines). [SYSTEM-INVENTORY.md](SYSTEM-INVENTORY.md)
lists the module inventory by capability area and gives each area a maturity level.

## 2. Architecture decision

**Keep the modular monolith.** The code already has the layering that the charter's Part 3 asks for: domain services that are
the single source of truth, an outbox for side effects, BullMQ jobs, immutable ledgers for stock, payments and finance, and one
database per business. No measured problem justifies microservices. See [ARCHITECTURE.md](ARCHITECTURE.md) and
[DECISIONS.md](../project/DECISIONS.md) ERP-OS-1.

**Business isolation is physical**: each store has its own database, its own Redis namespace and installation-bound tokens. There is
no shared database where data could leak between businesses. This is stronger than row-level tenancy and is kept.

## 3. Capability coverage against the charter (Part 4 checklist)

Legend: **Strong**: implemented, tested, in daily use. **Partial**: works, with a known gap. **Missing**: not built.

| Area | Level | Main gap (if any) |
|---|---|---|
| A. Core platform (auth, RBAC, audit, jobs, notifications) | Strong | Admin configuration has no change history or rollback → **being fixed (ERP-OS-W1)** |
| A. Feature flags | Partial | Flags come from the `ADMIN_FEATURES` env var (3 flags) and can't be switched from Admin |
| B. Product and catalog | Strong | — |
| C. Sales and orders | Strong | — |
| D. Inventory and costing | Strong | Moving-average costing only (verified); two purchase paths (Goods in, and PO→GRN) |
| E. Procurement | Strong | Purchase approvals by amount are not configurable |
| F. Finance and accounting | Strong | Double-entry, periods, statements, close. Owner-entered values stay owner-entered |
| G. Production | Partial | Production orders and BOM exist; Tahafi made-to-order flow is not modelled separately |
| H. CRM | Strong | Customer measurements are partial (size finder only) |
| I. Fulfilment and logistics | Strong | Steadfast is live; Pathao/RedX are in sandbox (see Part 12 #8) |
| J. Marketing and attribution | Strong | Meta ad spend import depends on a token reconnect |
| K. Reports and BI | Strong | No user-defined custom reports |
| L. Team and operations | Strong | Approval policies are code, not config |
| M. Automation | Partial | Rules engine (`AutomationRule`) with safe actions only; no visual workflow builder |
| N. Platform and infrastructure | Partial | System health page and backups before each deploy exist; a restore drill is not recorded |

## 4. Charter Part 12: known decisions, checked against the code

| # | Decision | Finding | Status |
|---|---|---|---|
| 1 | Stock covers finished goods, raw materials and packaging | Stock hub item kinds, materials, packaging records | VERIFIED |
| 2 | Reservations and releases follow explicit rules | Order state machine reserves; releases happen on cancel and void paths (docs/INVENTORY_INVARIANTS.md) | VERIFIED |
| 3 | A return is not sellable until it is physically received | Return scans never restock; inspection (`receiveReturnedParcel`, `returns.manage`) restocks (`parcel-scan.service.ts`) | VERIFIED |
| 4 | Pending COD is not auto-released after 48 h | `order.service.ts`: "COD orders still PENDING after 48 h are listed for a person; never released automatically" | VERIFIED |
| 5 | Costing policy | **Moving average** for stock and materials (`costing.service.ts`, `fill.service.ts`). FIFO appears only in the narrow case of cancelling unvalued layers | VERIFIED: moving average. No change proposed |
| 6 | Tahafi manufacturing | Production module exists; store capability decides which installation shows it | PARTIAL: made-to-order flow not modelled |
| 7 | Tahafi delivery ৳60 inside / ৳60 outside Dhaka | AZ and NM live zones are 60 / 120. **Tahafi's live database isn't reachable read-only from here** | BLOCKED: needs a Tahafi read |
| 8 | No second courier or gateway as a priority | **Discrepancy:** PR #268 added Pathao and RedX adapters (sandbox until keys are entered) under the owner's 2026-12-17 "implement all" brief | DOCUMENTED. Nothing removed; no further courier work planned |
| 9–10 | Keep customer, order, stock, costing and accounting history | Ledgers are append-only; migrations are additive; D28 keeps audit rows forever | VERIFIED |

## 5. Programme

Dependency-ordered waves. Each wave ships as its own PR with tests, browser evidence and docs. Full list:
[DEVELOPMENT-ROADMAP.md](DEVELOPMENT-ROADMAP.md).

1. **W1 Configuration history and rollback** (in progress): every store-settings save records before/after; any change can be put back.
2. W2 Extend history to delivery zones, SMS settings, catalog settings, rules and finance settings (one helper, one UI).
3. W3 Admin-controlled feature flags: a `FeatureFlag` table that overrides the env defaults, with dependency checks and history.
4. W4 Approval policies as configuration (purchase amount thresholds, price-override approvals), enforced on the backend.
5. W5 Production: Tahafi made-to-order (order → production order → finished goods) behind a store capability.
6. W6 Restore drill: a scripted backup → restore → smoke check, recorded in TEST-REPORT.
7. W7 Workflow builder over the existing rules engine (visual, versioned, no code execution).

## 6. Guardrails that do not change

- No live price changes, no forced stock or finance values, no automatic courier booking (owner rules).
- Additive database changes only; history is never rewritten.
- Production deploys, real messages, real bookings and real money movements need the owner's explicit yes.
- The design system in [docs/DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md) is the UI source of truth (admin: light, Apple-style).
