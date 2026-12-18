#!/usr/bin/env bash
# ERP OS W6 — backup restore drill. Proves a backup can actually be restored, without touching the live database.
#
#   bash docker/restore-drill.sh                    newest local backup (BACKUP_DIR, then ~/backups/predeploy)
#   bash docker/restore-drill.sh <file.sql.gz>      a given plain backup
#   BACKUP_AGE_IDENTITY=/root/restore/key.txt bash docker/restore-drill.sh <file.sql.gz.age>   an encrypted one
#
# What it does:
#   1. Checks the file (EXPECT_SHA256 if given, age decrypt for .age, gzip -t).
#   2. Creates a throwaway database restore_drill_<timestamp> next to the live one and restores the file into it with
#      ON_ERROR_STOP — any SQL error fails the drill.
#   3. Checks the copy: enough tables, the latest finished migration (compared with live), key row counts (compared with
#      live), and that the posted books balance (debits = credits).
#   4. Records one JSON line in $BACKUP_DIR/drills/restore-drills.jsonl and prints a summary. Exit 0 = passed.
#   5. Always drops the throwaway database (trap), pass or fail.
#
# The live database is only read (counts, latest migration). The drill database name is checked never to equal it.
# Disk: the copy needs about as much free space as the live database while it exists.
#
# DRILL_PSQL overrides how psql is run (default: psql inside the compose postgres container), e.g. for a local run:
#   DRILL_PSQL="psql -h localhost -U postgres" POSTGRES_DB=mydb bash docker/restore-drill.sh dump.sql.gz
set -euo pipefail

COMPOSE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$COMPOSE_DIR/.env"
LIVE_DB="${POSTGRES_DB:-$(grep -E '^POSTGRES_DB=' "$ENV_FILE" 2>/dev/null | cut -d= -f2- || true)}"
LIVE_DB="${LIVE_DB:-clothing_brand}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/clothing-brand}"
RECORD_DIR="${DRILL_RECORD_DIR:-$BACKUP_DIR/drills}"
MIN_TABLES="${DRILL_MIN_TABLES:-50}"
PSQL="${DRILL_PSQL:-docker compose -f $COMPOSE_DIR/docker-compose.yml exec -T postgres psql -U postgres}"
STAMP="$(date +%Y%m%d%H%M%S)"
DRILL_DB="restore_drill_${STAMP}"
WORK="$(mktemp -d)"
STARTED="$(date +%s)"

fail() { echo "DRILL FAILED: $*" >&2; RESULT="failed"; REASON="$*"; exit 1; }
q() { $PSQL -X -At -v ON_ERROR_STOP=1 -d "$1" -c "$2"; }

RESULT="failed"; REASON="did not finish"; FILE=""; SUMMARY="{}"
record() {
  mkdir -p "$RECORD_DIR"
  local took=$(( $(date +%s) - STARTED ))
  printf '{"at":"%s","result":"%s","reason":"%s","file":"%s","seconds":%s,"liveDb":"%s","checks":%s}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$RESULT" "${REASON//\"/\'}" "$FILE" "$took" "$LIVE_DB" "$SUMMARY" >> "$RECORD_DIR/restore-drills.jsonl"
}
cleanup() {
  local code=$?
  if [ -n "${CREATED:-}" ]; then $PSQL -X -q -d postgres -c "DROP DATABASE IF EXISTS \"$DRILL_DB\";" >/dev/null 2>&1 || echo "warning: could not drop $DRILL_DB — drop it by hand" >&2; fi
  rm -rf "$WORK"
  record || echo "warning: could not write the drill record" >&2
  exit "$code"
}
trap cleanup EXIT

[ "$DRILL_DB" != "$LIVE_DB" ] || fail "drill database name equals the live database"

# ── 1. the file ─────────────────────────────────────────────────────────────────────────────────────────────────────
FILE="${1:-}"
if [ -z "$FILE" ]; then
  FILE="$(ls -1t "$BACKUP_DIR"/*.sql.gz "$HOME"/backups/predeploy/*.sql.gz 2>/dev/null | head -1 || true)"
fi
[ -n "$FILE" ] && [ -f "$FILE" ] || fail "no backup file found (give one, or check $BACKUP_DIR)"
echo "Drill: $FILE → $DRILL_DB (live: $LIVE_DB)"
if [ -n "${EXPECT_SHA256:-}" ]; then
  [ "$(sha256sum "$FILE" | cut -d' ' -f1)" = "$EXPECT_SHA256" ] || fail "sha256 does not match EXPECT_SHA256"
fi
PLAIN="$FILE"
case "$FILE" in
  *.age)
    [ -n "${BACKUP_AGE_IDENTITY:-}" ] && [ -f "$BACKUP_AGE_IDENTITY" ] || fail "encrypted backup: set BACKUP_AGE_IDENTITY to the private key file"
    PLAIN="$WORK/backup.sql.gz"
    age -d -i "$BACKUP_AGE_IDENTITY" -o "$PLAIN" "$FILE" || fail "could not decrypt the backup"
    ;;
esac
gzip -t "$PLAIN" || fail "the backup is not a valid gzip file"
BYTES="$(wc -c < "$FILE" | tr -d ' ')"

# ── 2. restore into a throwaway database ────────────────────────────────────────────────────────────────────────────
$PSQL -X -q -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$DRILL_DB\";" >/dev/null || fail "could not create $DRILL_DB"
CREATED=1
if ! gunzip -c "$PLAIN" | $PSQL -X -q -v ON_ERROR_STOP=1 -d "$DRILL_DB" > "$WORK/restore.log" 2>&1; then
  tail -5 "$WORK/restore.log" >&2
  fail "the restore stopped on an SQL error"
fi

# ── 3. checks ───────────────────────────────────────────────────────────────────────────────────────────────────────
TABLES="$(q "$DRILL_DB" "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")"
[ "$TABLES" -ge "$MIN_TABLES" ] || fail "only $TABLES tables restored (expected at least $MIN_TABLES)"

last_migration() { q "$1" "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name DESC LIMIT 1" 2>/dev/null || echo ""; }
DRILL_MIG="$(last_migration "$DRILL_DB")"
LIVE_MIG="$(last_migration "$LIVE_DB")"
[ -n "$DRILL_MIG" ] || fail "no finished migrations in the restored copy"
MIG_NOTE="same as live"
if [ -n "$LIVE_MIG" ] && [ "$DRILL_MIG" != "$LIVE_MIG" ]; then
  BEHIND="$(q "$LIVE_DB" "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND migration_name > '$DRILL_MIG'")"
  MIG_NOTE="$BEHIND migration(s) behind live — the backup is older than the last deploy"
fi

counts=""
for t in Order Product Customer Payment JournalEntry AdminUser; do
  d="$(q "$DRILL_DB" "SELECT count(*) FROM \"$t\"" 2>/dev/null || echo "n/a")"
  l="$(q "$LIVE_DB" "SELECT count(*) FROM \"$t\"" 2>/dev/null || echo "n/a")"
  counts="$counts\"$t\":{\"backup\":\"$d\",\"live\":\"$l\"},"
  printf '  %-14s backup %-8s live %s\n' "$t" "$d" "$l"
done
[ "$(q "$DRILL_DB" "SELECT count(*) FROM \"AdminUser\"" 2>/dev/null || echo 0)" -gt 0 ] || fail "no admin accounts in the restored copy"

IMBALANCE="$(q "$DRILL_DB" "SELECT COALESCE(SUM(l.debit) - SUM(l.credit), 0) FROM \"JournalLine\" l JOIN \"JournalEntry\" e ON e.id = l.\"entryId\" WHERE e.status = 'POSTED'" 2>/dev/null || echo "n/a")"
case "$IMBALANCE" in
  n/a) BOOKS="no books tables" ;;
  0|0.00|-0.00) BOOKS="balanced" ;;
  *) fail "posted books do not balance in the restored copy (debits − credits = $IMBALANCE)" ;;
esac

SUMMARY="{\"bytes\":$BYTES,\"tables\":$TABLES,\"migration\":\"$DRILL_MIG\",\"migrationNote\":\"$MIG_NOTE\",\"books\":\"$BOOKS\",\"counts\":{${counts%,}}}"
RESULT="passed"; REASON=""
echo "  tables         $TABLES"
echo "  migration      $DRILL_MIG ($MIG_NOTE)"
echo "  books          $BOOKS"
echo "DRILL PASSED in $(( $(date +%s) - STARTED ))s — recorded in $RECORD_DIR/restore-drills.jsonl"
