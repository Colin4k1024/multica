#!/usr/bin/env bash
# Restore drill for a set produced by scripts/local-backup.sh.
#
# It never touches the live database or the live attachment volume:
#   - the dump is restored into a scratch database `restore_check`
#   - the attachment archive is extracted into a temporary directory
# Then it prints row counts and file counts so a restore can be compared with
# the live side. Re-run after every backup medium change.
set -euo pipefail

cd "$(dirname "$0")/.."

SET_DIR="${1:-}"
PG_CONTAINER="${PG_CONTAINER:-multica-postgres-1}"
UPLOAD_VOLUME="${UPLOAD_VOLUME:-multica_backend_uploads}"
SCRATCH_DB="${SCRATCH_DB:-restore_check}"

if [ -z "$SET_DIR" ] || [ ! -f "$SET_DIR/db.dump" ]; then
  echo "usage: $0 <backup-dir>   (e.g. \$HOME/.cangming-backups/20260101T000000Z)" >&2
  exit 1
fi

echo "==> verify checksums"
( cd "$SET_DIR" && shasum -a 256 -c SHA256SUMS )

echo "==> restore dump into $SCRATCH_DB (live database untouched)"
docker exec "$PG_CONTAINER" sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c 'drop database if exists $SCRATCH_DB' -c 'create database $SCRATCH_DB'" >/dev/null
docker exec -i "$PG_CONTAINER" sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $SCRATCH_DB --no-owner --no-acl" < "$SET_DIR/db.dump"

echo "==> row counts (scratch | live)"
for t in user workspace issue comment attachment agent_task_queue; do
  scratch=$(docker exec "$PG_CONTAINER" sh -c "psql -U \"\$POSTGRES_USER\" -d $SCRATCH_DB -Atc 'select count(*) from \"$t\"'" 2>/dev/null || echo "n/a")
  live=$(docker exec "$PG_CONTAINER" sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -Atc 'select count(*) from \"$t\"'" 2>/dev/null || echo "n/a")
  printf '  %-12s %6s | %6s\n' "$t" "$scratch" "$live"
done

echo "==> attachment archive"
TMP="$(mktemp -d)"
tar -xzf "$SET_DIR/uploads.tar.gz" -C "$TMP"
archived=$(find "$TMP" -type f | wc -l | tr -d ' ')
live_files=$(docker run --rm -v "$UPLOAD_VOLUME":/data:ro alpine sh -c 'find /data -type f | wc -l' | tr -d ' ')
echo "  files in archive: $archived | files in live volume: $live_files"
if [ "$archived" != "$live_files" ]; then
  echo "  NOTE: counts differ — a write may have landed after the backup; re-run the backup and compare again."
fi
rm -rf "$TMP"

echo "==> drop scratch database"
docker exec "$PG_CONTAINER" sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c 'drop database if exists $SCRATCH_DB'" >/dev/null

echo
echo "restore drill finished; live database and volume were not modified."
