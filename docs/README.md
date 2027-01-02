# Documentation index

Start with [MASTER_SYSTEM_INVENTORY.md](MASTER_SYSTEM_INVENTORY.md), the platform map. Files stay flat in this folder because source comments cite them by path; this page groups them instead.

## ERP transformation programme (from 2026-12-18)

- [master/MASTER-ERP-BLUEPRINT.md](master/MASTER-ERP-BLUEPRINT.md): verified state, coverage, Part 12 checks, waves
- [master/](master/): architecture, database, dependency map, workflows, security, design system, research index, roadmap, debt
- [project/PROGRESS.md](project/PROGRESS.md): **read first in a new session**. Current wave, checkpoint, next action
- [project/](project/): decisions, issues, test report, releases, next tasks
- [project/BACKLOG.md](project/BACKLOG.md): what to build next for customising and ease of use, with the research behind it
- [modules/](modules/): per-module audit → final review (configuration first)

## Platform and architecture

- [MASTER_SYSTEM_INVENTORY.md](MASTER_SYSTEM_INVENTORY.md): what exists and where
- [TARGET_ARCHITECTURE.md](TARGET_ARCHITECTURE.md), [architecture-roadmap.md](architecture-roadmap.md)
- [MASTER_ARCHITECTURE_AUDIT.md](MASTER_ARCHITECTURE_AUDIT.md), [MASTER_ERP_FINANCE_MANUFACTURING_BLUEPRINT.md](MASTER_ERP_FINANCE_MANUFACTURING_BLUEPRINT.md)
- [SSOT_REGISTRY.md](SSOT_REGISTRY.md): one row per business fact
- [METRICS_REGISTRY.md](METRICS_REGISTRY.md): every reported number
- [OWN_TAGS.md](OWN_TAGS.md): the store's own tags on orders and customers
- [OWN_FIELDS.md](OWN_FIELDS.md): the store's own fields on orders and customers
- [OWN_ROLES.md](OWN_ROLES.md): roles a store makes itself
- [RULES.md](RULES.md): when something happens to an order, do this
- [PAPERS.md](PAPERS.md): how invoices, vouchers, statements and payslips print
- [STATUS_NAMES.md](STATUS_NAMES.md): what the team calls each order status
- [NEW_ORDER_FORM.md](NEW_ORDER_FORM.md): which optional parts it has, what is required, and the order of its cards
- [ALL_RULES.md](ALL_RULES.md): every rule on one page, what it was at first, who changed it, putting it back
- [OWN_REPORTS.md](OWN_REPORTS.md): reports people build themselves, and getting them in the morning
- [INBOX_HELPER.md](INBOX_HELPER.md): saved answers, products and orders beside a chat
- [SAVED_VIEWS.md](SAVED_VIEWS.md): saved filters on a list, and the one it opens with
- [REASON_LISTS.md](REASON_LISTS.md): the reasons staff pick from, and how a store makes them its own
- [BUSINESS_DECISIONS.md](BUSINESS_DECISIONS.md): decisions the owner has made

## Design and storefront

- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md): source of truth for tokens, recipes and motion
- [brand/](brand/): brand assets and samples
- [STOREFRONT_READ_MODEL.md](STOREFRONT_READ_MODEL.md), [ACCOUNT_HOME.md](ACCOUNT_HOME.md), [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md)
- [VARIANT_GROUPS_AND_LANDING_PAGES.md](VARIANT_GROUPS_AND_LANDING_PAGES.md)
- [AD_PIXELS.md](AD_PIXELS.md), [SMART_ANALYTICS_PLAN.md](SMART_ANALYTICS_PLAN.md)

## Admin and products

- [ADMIN_FOUNDATIONS.md](ADMIN_FOUNDATIONS.md)
- [PRODUCT_BUILDER.md](PRODUCT_BUILDER.md), [product-catalog.md](product-catalog.md)
- [product-builder-report.md](product-builder-report.md), [product-management-report.md](product-management-report.md)

## Orders, pricing and payments

- [ORDER_STATE_MACHINE.md](ORDER_STATE_MACHINE.md), [ORDER_OPERATIONS.md](ORDER_OPERATIONS.md), [ORDER_ADJUSTMENTS.md](ORDER_ADJUSTMENTS.md)
- [CALLING_MODE.md](CALLING_MODE.md) — one customer at a time: orders to confirm and incomplete orders; [INCOMPLETE_ORDERS.md](INCOMPLETE_ORDERS.md)
- [PRICING_INVARIANTS.md](PRICING_INVARIANTS.md), [PRICING_PIPELINE.md](PRICING_PIPELINE.md)
- [PAYMENT_LEDGER.md](PAYMENT_LEDGER.md), [COURIER_COSTS.md](COURIER_COSTS.md)

## Stock, warehouse and production

- [STOCK_HUB.md](STOCK_HUB.md), [INVENTORY_INVARIANTS.md](INVENTORY_INVARIANTS.md), [WAREHOUSE_OPERATIONS.md](WAREHOUSE_OPERATIONS.md)
- [MANUFACTURING.md](MANUFACTURING.md), [MATERIALS_PURCHASING.md](MATERIALS_PURCHASING.md), [COST_SHEET.md](COST_SHEET.md)

## Finance

- Overview: [FINANCE_CENTER.md](FINANCE_CENTER.md), [FINANCE_OWNER_HOME.md](FINANCE_OWNER_HOME.md), [FINANCE_OWNER_BOOKS.md](FINANCE_OWNER_BOOKS.md), [FINANCE_PROFIT_DASHBOARD.md](FINANCE_PROFIT_DASHBOARD.md)
- Core phases: [1](FINANCE_PHASE_1.md), [2](FINANCE_PHASE_2.md), [3](FINANCE_PHASE_3.md), [4](FINANCE_PHASE_4.md), [4C](FINANCE_PHASE_4C.md), [4D](FINANCE_PHASE_4D.md), [4E](FINANCE_PHASE_4E.md), [4F](FINANCE_PHASE_4F.md), [4G](FINANCE_PHASE_4G.md)
- Modules: [statements](FINANCE_STATEMENTS.md), [expenses](FINANCE_EXPENSES.md), [payroll](FINANCE_PAYROLL.md), [fixed assets](FINANCE_FIXED_ASSETS.md), [loans](FINANCE_LOANS.md), [budgets](FINANCE_BUDGETS.md), [equity](FINANCE_EQUITY.md), [alerts](FINANCE_ALERTS.md)

## Deployment and setup

- [DEPLOYMENT.md](DEPLOYMENT.md): deploy and rollback runbook
- [STORE_DEPLOYMENT.md](STORE_DEPLOYMENT.md): one codebase, one deployment per store
- [installations/](installations/): per-store notes, adding a store, moving to a new VPS
- [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md), [INTEGRATIONS.md](INTEGRATIONS.md), [META_INBOX_SETUP.md](META_INBOX_SETUP.md), [DEMO_DATA.md](DEMO_DATA.md)

## Plans and history

- [superpowers/plans/](superpowers/plans/): implementation plans
- [history/](history/): finished phase audits, sign-offs and contracts. Kept for reference and no longer updated.
