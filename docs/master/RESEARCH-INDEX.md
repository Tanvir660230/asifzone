# Research index

One row per researched decision. Earlier research lives in docs/ERP_REDESIGN_BLUEPRINT_2026-12-17.md (Shopify admin, Dynamics
role workspaces, Odoo activities, Bangladesh multi-courier tools) and the finance and ERP blueprint Docs.

## R-1 Configuration change history and rollback (2026-12-18, W1)

**Need:** a saved setting (VAT, payment methods, courier fees, return policy) can be changed by mistake, and today nobody can
see what it was before or put it back. The audit log stores only "PATCH /api/settings".

| Approach | How it works | Fit |
|---|---|---|
| ERPNext **Version** doctype | One Version row per save. `changed` = list of [field, old, new], only modified fields. Per-DocType "track changes" switch | Chosen model: per-save, changed fields only |
| Odoo **mail.tracking.value** | Per tracked field (`tracking=True`), old and new values linked to a chatter message | Same idea, tied to a messaging model we don't need |
| Dynamics 365 / Dataverse **auditing** | Org, table and column switches. Logs an update only when the value actually changed. Retention is configurable (default 30 days, -1 = forever) | Confirms "record only real changes". We keep rows forever (D28) |
| Full snapshot per save | Copy the whole row each time | Simple but noisy. Diffs are what people read; rejected |
| Event sourcing for settings | Settings derived from events | Too much complexity for singleton config; rejected |

**Decision:** append-only `ConfigRevision` rows with field-level before/after (ERPNext/Dataverse shape). "Put back" is a new
save through the same validation, linked by `restoredFromId`. History is never rewritten. Images are not restorable because the
old file is deleted when replaced.

Sources:
- https://docs.frappe.io/erpnext/v14/user/manual/en/using-erpnext/document-versioning
- https://docs.frappe.io/framework/user/en/audit-trail
- https://sources.debian.org/src/odoo/18.0.0%2Bdfsg-2/addons/account/tests/test_mail_tracking_value.py
- https://learn.microsoft.com/power-platform/admin/manage-dataverse-auditing
- https://learn.microsoft.com/power-apps/developer/data-platform/auditing/retrieve-audit-data
