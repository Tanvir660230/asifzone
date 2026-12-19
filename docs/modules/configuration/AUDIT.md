# Configuration: audit (2026-12-18)

- Storage: StoreSetting singleton (≈60 fields), TaxSetting (authority for VAT), ShippingZone/ShippingRate (authority for
  delivery fees), CatalogSetting, SmsNotificationSetting, IntegrationSetting (sealed secrets), StockItemSetting, PackingRule,
  CourierNoteRule, AutomationRule. Each has its own zod schema and service.
- Writes: `PATCH /api/settings` (settings.manage, owner only), saved one section at a time by the UI.
- Audit: the generic middleware wrote `settings.update` with `{method, path}` only. **No before or after values, no history
  view and no rollback.** Integrations record changed key names only, which is right for secrets.
- Cache: Redis `settings:singleton` (5 min) + storefront tag revalidation on save.
- Feature flags: env-only (`ADMIN_FEATURES`); three flags.
