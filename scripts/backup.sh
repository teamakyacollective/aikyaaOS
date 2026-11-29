#!/usr/bin/env bash
# Database backup: dumps DATABASE_URL to a compressed file.
#
#   npm run backup                       # writes ./backups/nucleus-<timestamp>.sql.gz
#   BACKUP_DIR=/mnt/backups npm run backup
#
# Optional off-site copy: set BACKUP_S3_URI (e.g. s3://my-bucket/nucleus/) and
# have the AWS CLI configured (works with R2 via AWS_ENDPOINT_URL).
# Keeps the newest KEEP_DAYS days of local backups (default 14).
# Restore with: gunzip -c FILE.sql.gz | psql "$DATABASE_URL"
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p "$BACKUP_DIR"

file="$BACKUP_DIR/nucleus-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 > "$file"
echo "Wrote $file ($(du -h "$file" | cut -f1))"

if [[ -n "${BACKUP_S3_URI:-}" ]]; then
  aws s3 cp "$file" "$BACKUP_S3_URI"
  echo "Copied to $BACKUP_S3_URI"
fi

find "$BACKUP_DIR" -name 'nucleus-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
