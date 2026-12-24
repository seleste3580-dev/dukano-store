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
docker compose stop app
docker compose run --rm -T --no-deps app sh -c 'rm -rf /data/store.db* /data/uploads && tar -xz -C /data' < "$COPY"
docker compose up -d --wait
echo "Restored $FILE"
