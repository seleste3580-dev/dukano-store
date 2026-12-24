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
  # BusyBox tar only honours one -C, so everything is gathered in one folder first.
  rm -rf /data/.backup
  mkdir /data/.backup
  trap "rm -rf /data/.backup" EXIT
  node server/backup.js /data/.backup/store.db >&2
  ln -s ../uploads /data/.backup/uploads
  tar -czh -C /data/.backup store.db uploads' > "$FILE.part"
tar -tzf "$FILE.part" >/dev/null
mv "$FILE.part" "$FILE"
find backups -name 'store-*.tar.gz' | sort -r | tail -n +15 | xargs -r rm --
echo "Saved $FILE"
