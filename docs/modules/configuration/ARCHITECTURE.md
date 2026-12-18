# Configuration: architecture

```
PATCH /api/settings ─► updateSettings(input, actor)
                         └─ $transaction:
                              before = snapshot(StoreSetting + TaxSetting.shippingTaxable)
                              write StoreSetting, applySettingsToPricingConfig (TaxSetting, ShippingRate)
                              after  = snapshot(...)
                              recordConfigRevision(diffConfig(before, after, fields sent))
POST /api/settings/history/:id/restore ─► restoreSettingsRevision
                         └─ load revision → drop image fields → updateSettingsSchema.parse(before values)
                            → updateSettings(..., { restoredFromId }) → audit settings.restore
GET  /api/settings/history?limit&before ─► listConfigRevisions (cursor pagination, admin name)
```

- `domain/config/config-revisions.ts` is generic (`scope`, `entityId`). W2 adds scopes for other settings without new tables.
- W2 scope `shipping-zones` (2026-12-18): one entityId per zone. Adding, changing and removing a zone each write a revision in the same transaction (fields: name, priority, isActive, matches as `FIELD:value`, fee, freeOverAmount). A put-back goes through `updateShippingZone` / `createShippingZone`, so the default-zone and seeded-zone rules and the legacy fee mirror still apply. A removed zone comes back as a new zone. Undoing the creation of a zone is refused (remove it instead). Routes: `GET /api/settings/shipping-zones/history`, `POST /api/settings/shipping-zones/history/:id/restore` (settings.manage, owner only). UI: Delivery zones › Recent changes.
- W2 scopes `sms-settings` (singleton) and `automation-rules` (one entityId per rule), same rules: written in the save transaction, put back through the normal save (`updateSmsSettings`, `updateRule` / `createRule` with every check), a removed rule comes back as a new rule, undoing a creation is refused. Routes `GET /api/sms-settings/history`, `POST /api/sms-settings/history/:id/restore`, `GET /api/automation/rules/history`, `POST /api/automation/rules/history/:id/restore` (settings.manage, owner only).
- W2 scope `catalog-settings` (singleton, 2026-12-18): the SKU prefix and pattern. Written in the save transaction; a put-back goes through `updateSkuSettings` and `skuSettingsSchema`, so an invalid pattern is refused (409 RESTORE_INVALID). SKUs already given out never change. Routes `GET /api/catalog/sku-settings/history`, `POST /api/catalog/sku-settings/history/:id/restore` (catalog.configure, owner only). UI: Catalog › SKUs › Recent changes.
- Finance business settings (name, fiscal year start, opening date, alert thresholds) are not a config scope: `updateBusinessSettings` already writes a finance audit row with before/after (D28), shown in Money › Activity, and its locks (fiscal year, opening date) must not be bypassed by a put-back.
- Web: one component, `components/admin/settings/change-history.tsx`, shows every history (zones, SMS, rules): who, when, before → after, Put back / Bring back with a preview. Each history query sits under its list's key, so saving the list refreshes its history.
- Before and after are read **inside** the save's transaction, so a concurrent save can't produce a wrong diff.
- Values are stored as plain JSON (Decimal → number, Date → ISO).
- Secrets never enter ConfigRevision. IntegrationSetting keeps its key-names-only audit.
