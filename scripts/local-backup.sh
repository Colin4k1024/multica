#!/usr/bin/env bash
# Local-only backup for the self-host smoke stack.
#
# Scope: PostgreSQL dump + attachment volume + the secrets needed to read them
# (.env holds JWT_SECRET and the DB password; data_encryption_key rows are the
# wrapped data keys). All three must be restored together or nothing decrypts.
#
#   ./scripts/local-backup.sh            # writes one timestamped set
#   BACKUP_ROOT=/Volumes/other ./scripts/local-backup.sh
#
# The default destination lives outside the repository on purpose: a backup
# inside the working tree can be committed by accident.
#
# TODO(replace before real use): BACKUP_ROOT points at the local disk only.
# Point it at a second machine or an external medium; a backup on the same
# disk as the database does not survive disk loss.
set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_ROOT="${BACKUP_ROOT:-$HOME/.cangming-backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BACKUP_ROOT/$STAMP"
PG_CONTAINER="${PG_CONTAINER:-multica-postgres-1}"
UPLOAD_VOLUME="${UPLOAD_VOLUME:-multica_backend_uploads}"
COMPOSE_FILES=(-f docker-compose.selfhost.yml -f docker-compose.independent.yml -f docker-compose.local-mail.yml)
KEEP_DAYS="${KEEP_DAYS:-30}"

if ! docker inspect "$PG_CONTAINER" >/dev/null 2>&1; then
  echo "error: container $PG_CONTAINER is not running" >&2
  exit 1
fi

mkdir -p "$DEST"
chmod 700 "$DEST"

echo "==> postgres dump"
docker exec "$PG_CONTAINER" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DEST/db.dump"
docker exec "$PG_CONTAINER" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select count(*) from data_encryption_key"' > "$DEST/data_encryption_key.count"
docker exec "$PG_CONTAINER" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -t data_encryption_key' > "$DEST/data_encryption_key.dump"

echo "==> attachment volume"
docker run --rm -v "$UPLOAD_VOLUME":/data:ro -v "$DEST":/backup alpine \
  tar -czf /backup/uploads.tar.gz -C /data .

echo "==> secrets"
if [ -f .env ]; then
  install -m 600 .env "$DEST/env.backup"
fi

echo "==> manifest"
( cd "$DEST" && shasum -a 256 db.dump data_encryption_key.dump uploads.tar.gz env.backup 2>/dev/null > SHA256SUMS )
( cd "$DEST" && ls -lh . )

echo "==> prune older than ${KEEP_DAYS} days under $BACKUP_ROOT"
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime "+$KEEP_DAYS" -print -exec rm -rf {} + 2>/dev/null || true

echo
echo "backup written to: $DEST"
echo "restore drill:     ./scripts/local-restore-check.sh $DEST"
