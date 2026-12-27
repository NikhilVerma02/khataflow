#!/bin/sh
set -eu

TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
BACKUP_DIR="/backups"
OUT_FILE="${BACKUP_DIR}/khataflow-${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
PGPASSWORD="${POSTGRES_PASSWORD}" pg_dump -h db -U "${POSTGRES_USER:-khataflow}" -d "${POSTGRES_DB:-khataflow}" | gzip > "${OUT_FILE}"

# Retain the last 30 daily backups
find "${BACKUP_DIR}" -name "khataflow-*.sql.gz" -type f -mtime +30 -delete
echo "Backup saved: ${OUT_FILE}"
