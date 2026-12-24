#!/usr/bin/env bash
# Saves the database and photos to backups/ and keeps the newest 14.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups

FILE="backups/store-$(date +%Y%m%d-%H%M%S).tar.gz"
while [[ -e $FILE ]]; do sleep 1; FILE="backups/store-$(date +%Y%m%d-%H%M%S).tar.gz"; done
trap 'rm -f "$FILE.part"' EXIT
docker compose exec -T app sh -c '
  set -e
  rm -f /tmp/store.db
  node server/backup.js /tmp/store.db >&2
  tar -cz -C /tmp store.db -C /data uploads
  rm -f /tmp/store.db' > "$FILE.part"
tar -tzf "$FILE.part" >/dev/null
mv "$FILE.part" "$FILE"
find backups -name 'store-*.tar.gz' | sort -r | tail -n +15 | xargs -r rm --
echo "Saved $FILE"
