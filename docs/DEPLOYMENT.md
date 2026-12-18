# Deployment and Rollback Runbook

**Policy (BD-11.5):**
- Brief downtime is acceptable. There is one application stack and no blue/green.
- Migrations are additive (expand/contract), so the **previous** code always runs on the **new** schema.

**Pipeline:** `.github/workflows/ci.yml`, jobs `deploy-asifzone`, `deploy-nasihamart` and `deploy-tahafi`, run on the
self-hosted VPS runner after `test` passes on `main` — **each only after the owner approves it** in its GitHub
Environment (`production-asifzone`, `production-nasihamart`, `production-tahafi`, required reviewer; blueprint tab 13
G-2). Approve one store, check it, then the next; a store not approved is not deployed. Always approve the newest run.
Each job fast-forwards that store's checkout and runs `bash docker/deploy.sh` (one at a time on the VPS, `flock`); it
never writes `docker/.env`, which lives on the server.

## What `docker/deploy.sh` does

| Step | Command (default) | On failure |
|---|---|---|
| 1. Backup | `pg_dump -U postgres clothing_brand \| gzip` → `~/backups/predeploy/predeploy-<sha>-<ts>.sql.gz` | stop; nothing changed |
| 2. Verify backup | file present, ≥ `MIN_BACKUP_BYTES` (1024), `gzip -t` passes | stop; nothing changed |
| 3. Build | with `PREBUILT_TAG` (set by CI): download `ghcr.io/tanvir660230/asifzone-{api,web}:<sha>` and tag them as compose's own image names; otherwise, or if that fails, `docker compose build api`, then `web` (old containers keep serving) | stop; old containers still serving |
| 4. Migrate | `docker compose run --rm api npx prisma migrate deploy`, **new** image, **before** switching | stop; old containers still serving (old code works on the expanded schema) |
| 5. Switch | `docker compose up -d api web` (brief downtime) | stop |
| 6. Readiness | poll `GET /health/ready` inside the api container every 3 s for up to **120 s**: PostgreSQL, Redis, outbox dispatcher | **fail the deploy** |
| 7. Proxy | `docker compose restart nginx` | fail |

- **Liveness vs readiness:** `GET /health` is liveness (the process is up). `GET /health/ready` is readiness (it can
  serve traffic). A process can be alive but not ready, for example with Redis down or the dispatcher not yet ticking.
- **Ready-made images:** on a push to main, the `images` job in `.github/workflows/ci.yml` builds the api and web images
  once on a GitHub runner and pushes them to GitHub's registry (one image serves every store). Each store's deploy job
  logs in with the job's own token, downloads them and logs out, so the 1-vCPU VPS no longer builds both images for each
  store. No secret to set up. If the images job, the login or the download fails, `deploy.sh` builds on the server as
  before. A manual `bash docker/deploy.sh` (no `PREBUILT_TAG`) always builds on the server.
- **Testing the script:** each step is a shell function. Tests replace them with stubs via
  `DEPLOY_HOOKS=<file>` (`apps/api/src/domain/identity/deploy-script.test.ts`).

## Rollback

1. **Code rollback (the normal case).** Re-run the deploy job for the previous good commit: revert on `main`, or
   re-run that commit's workflow.
   - No database change is needed: Phase 11's migration only **adds** a column, two tables and one partial index, and
     older code ignores them.
   - After rolling back past Phase 11, customers signed in with the new opaque refresh tokens must sign in again. Old
     code can't read those tokens.
   - The Phase 11 identity protections (verified-phone login, proof-before-claim, guest attachment rules) are absent
     until Phase 11 is redeployed.
2. **Data restore (only for data corruption).** Use the step-1 backup:
   `gunzip -c ~/backups/predeploy/predeploy-<sha>-<ts>.sql.gz | docker compose exec -T postgres psql -U postgres clothing_brand`
   into a freshly recreated database, following `docker/backup.sh`'s restore notes.
   **Every write made since the backup is lost.** Decide explicitly before doing it.
3. **Schema contraction** (dropping a column or table) is never part of a rollback. Any later contraction is its own,
   explicitly approved step.

## Operational checks after a deploy

- `GET /health/ready` → `{"ready":true,"checks":{"postgres":true,"redis":true,"outboxDispatcher":true}}`
- `GET /api/v1/ops/attention`, either signed in with `ops.read` or with `Authorization: Bearer $OPS_MONITOR_TOKEN`
  (set the token in `docker/.env` to enable the monitor path). Every `signals` value should be `0`; `needsAttention` is
  their sum.
- Logs are JSON lines on stdout. Each request line carries its `correlationId`, also returned as the `X-Correlation-Id`
  response header and stored on outbox rows.

## Restore drill (ERP OS W6)

A backup only counts once it has been restored. `docker/restore-drill.sh` restores a backup into a throwaway database
(`restore_drill_<timestamp>`) next to the live one, checks it, records the result and drops it. The live database is only
read.

```bash
bash docker/restore-drill.sh                       # newest local backup (BACKUP_DIR, then ~/backups/predeploy)
bash docker/restore-drill.sh /var/backups/clothing-brand/clothing_brand-20261218-020000.sql.gz
BACKUP_AGE_IDENTITY=/root/restore/key.txt bash docker/restore-drill.sh database.sql.gz.age   # encrypted Drive copy
```

The drill checks the following, and any failure exits 1:
- **The file:** `EXPECT_SHA256` when given, the age decrypt and `gzip -t`.
- **The restore:** it runs with `ON_ERROR_STOP`, so any SQL error fails the drill.
- **Tables:** at least 50.
- **Admin accounts:** the copy has some.
- **Books:** posted entries balance (debits = credits).
- **Migration:** the latest finished one, compared with live. A backup older than the last deploy is reported, not failed.
- **Row counts:** for orders, products, customers, payments, journals and admins, side by side with live.

Each run appends one JSON line to `$BACKUP_DIR/drills/restore-drills.jsonl`. That file is the record of when restores
were last proven.

Suggested schedule (owner decision; not installed automatically): monthly, after the nightly backup, e.g.
`30 3 1 * * bash /opt/<store>/docker/restore-drill.sh >> /var/log/clothing-brand-restore-drill.log 2>&1`. The copy needs
about as much free disk as the live database while it exists.

Verified locally on 2026-12-19:
- A real `pg_dump` of a test database restored with 251 tables and the same migration as live, the books balanced,
  and it passed in 4 s.
- A non-gzip file and a dump cut short both failed with the reason recorded, and the throwaway database was dropped
  every time.
