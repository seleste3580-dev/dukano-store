#!/usr/bin/env bash
# Replaces the current data with a backup: ./deploy/restore.sh backups/store-....tar.gz
set -euo pipefail
FILE=$(realpath "${1:?Usage: $0 <backup-file>}")
cd "$(dirname "$0")/.."
tar -tzf "$FILE" | grep -x store.db >/dev/null || { echo "That is not a store backup." >&2; exit 1; }

read -rp "This replaces all current products, orders and accounts. Type RESTORE to continue: " ANSWER
[[ $ANSWER == RESTORE ]] || exit 1

# Work from a copy, because the safety backup below may remove the oldest file.
COPY=$(mktemp)
trap 'rm -f "$COPY"' EXIT
cp "$FILE" "$COPY"
./deploy/backup.sh
# Whatever happens next, bring the store back up.
trap 'rm -f "$COPY"; docker compose up -d --wait' EXIT
docker compose stop app
docker compose run --rm -T --no-deps app sh -c '
  set -e
  rm -rf /data/.restore
  mkdir /data/.restore
  trap "rm -rf /data/.restore" EXIT
  tar -xz -C /data/.restore
  DATA_DIR=/data/.restore node server/check.js
  rm -rf /data/store.db* /data/uploads
  mv /data/.restore/store.db /data/.restore/uploads /data/' < "$COPY"
echo "Restored $FILE"
