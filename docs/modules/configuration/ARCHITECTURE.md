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
- Before and after are read **inside** the save's transaction, so a concurrent save can't produce a wrong diff.
- Values are stored as plain JSON (Decimal → number, Date → ISO).
- Secrets never enter ConfigRevision. IntegrationSetting keeps its key-names-only audit.
