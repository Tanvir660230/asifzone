# System inventory (capability view)

The file-by-file map stays in [docs/MASTER_SYSTEM_INVENTORY.md](../MASTER_SYSTEM_INVENTORY.md). Source comments cite it by
path, so it is not moved. This page groups the same system by charter capability area and points to the owning code and doc.

| Area | Owning code | Key models | Deep doc |
|---|---|---|---|
| Installations / business isolation | `packages/shared/src/installation.ts`, `runtime-config.ts`, `apps/api/src/config` | (one DB per store) | STORE_DEPLOYMENT.md, installations/ |
| Auth and RBAC | `apps/api/src/modules/auth`, `domain/auth`, `packages/shared/src/permissions.ts` | AdminUser, RefreshToken, ServiceKey | MASTER_SYSTEM_INVENTORY §5 |
| Audit | `apps/api/src/middlewares/audit.ts`, `lib/audit.ts`, `modules/audit` | AuditLog, FinanceAuditEntry | §8 |
| Configuration | `modules/settings`, `domain/config` | StoreSetting, TaxSetting, ShippingZone/Rate, CatalogSetting, IntegrationSetting, SmsNotificationSetting, **ConfigRevision (new)** | TARGET_ARCHITECTURE §7, modules/configuration |
| Rules and automation | `modules/automation`, outbox consumer `automation-rules` | AutomationRule, AutomationRun, WorkTask | ERP_REDESIGN_BLUEPRINT (rules) |
| Catalog | `modules/products`, `catalog`, `categories`, `attributes`, `product-families` | Product, ProductVariant, … | PRODUCT_BUILDER.md, product-catalog.md |
| Pricing | `domain/pricing` | TaxSetting, ShippingZone, FlashSale, Bundle, Coupon | PRICING_PIPELINE.md, PRICING_INVARIANTS.md |
| Orders | `modules/orders`, `domain/orders` | Order, OrderItem, OrderStatusHistory | ORDER_STATE_MACHINE.md, ORDER_OPERATIONS.md |
| Payments | `domain/payments`, `modules/payments` | Payment ledger | PAYMENT_LEDGER.md |
| Stock | `domain/stock`, `modules/inventory`, `warehouse` | Stock hub journals, counts, reservations | STOCK_HUB.md, INVENTORY_INVARIANTS.md, WAREHOUSE_OPERATIONS.md |
| Purchasing | `modules/purchasing` | Supplier, PO, GRN, supplier invoices | MATERIALS_PURCHASING.md |
| Production | `domain/manufacturing`, `modules/manufacturing` | Production orders, recipes, materials | MANUFACTURING.md, COST_SHEET.md |
| Finance | `domain/finance`, `modules/finance` | Journals, accounts, periods | FINANCE_*.md |
| Courier and fulfilment | `modules/courier`, `shipments`, `parcel-scans`, `providers/courier` | Shipment, parcel scans, payouts | COURIER_COSTS.md |
| CRM and inbox | `modules/customers`, `inbox`, `social-inbox`, `phone-calls` | Customer, conversations, calls | ACCOUNT_HOME.md, META_INBOX_SETUP.md |
| Marketing | `modules/campaigns`, `landing-pages`, `coupons`, `flash-sales` | Campaign, LandingPage | AD_PIXELS.md, VARIANT_GROUPS_AND_LANDING_PAGES.md |
| Analytics and BI | `modules/analytics`, `bi`, `metrics`, `targets`, `domain/metrics` | Metrics registry | METRICS_REGISTRY.md, SMART_ANALYTICS_PLAN.md |
| Platform | `modules/ops`, `outbox`, `storage`, `jobs` | OutboxEvent, client-error log | DEPLOYMENT.md, PERFORMANCE_BASELINE.md |

Counts (2026-12-18, `origin/main`): 241 models · 225 migrations · 47 API modules · 141 admin pages · 346 API test files ·
49 Playwright specs.
