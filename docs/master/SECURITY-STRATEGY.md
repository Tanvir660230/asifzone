# Security strategy

| Control | Where | State |
|---|---|---|
| Admin auth: JWT access + rotating refresh, CSRF double-submit, optional 2FA | `modules/auth` | In place |
| Backend permission checks on every admin route | `requirePermission`, `packages/shared/src/permissions.ts` | In place; route × role matrix test |
| Owner-only permissions (`settings.manage`, `finance.configure`, `users.manage`, …) | `OWNER_ONLY_PERMISSIONS` | In place |
| Secrets sealed at rest (AES-GCM, field-bound) and write-only in the UI | `lib/secret-box.ts`, Settings › Integrations | In place |
| Audit of every admin write; rows kept forever (D28) | audit middleware | In place |
| Configuration change history with before/after and rollback | `ConfigRevision` | **W1 (this branch)** |
| Outbound provider guard outside production | `lib/provider-guard.ts` | In place |
| Business isolation (DB, Redis, tokens per installation) | installation guard tests | In place |
| Rate limits on auth, OTP, order tracking | middlewares | In place |
| Dependency audit | CI | Partial: overrides are managed by hand (e.g. vite) |

Rules engine safety: rule actions are a closed list (task, assign calls, hold, note, alert). No code, SQL or shell
runs from admin input. Rules never book couriers or change prices.

Open items: [TECHNICAL-DEBT.md](TECHNICAL-DEBT.md) and MASTER_SYSTEM_INVENTORY §29.
