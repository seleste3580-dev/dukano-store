#!/usr/bin/env bash
# Backs up, pulls the latest code and restarts. Returns to the previous version if the new one is unhealthy.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
  echo "There are local code changes here. Commit or discard them first." >&2
  exit 1
fi

./deploy/backup.sh
PREVIOUS=$(git rev-parse HEAD)
git pull --ff-only

if docker compose up -d --build --wait; then
  echo "Updated to $(git rev-parse --short HEAD)."
else
  echo "The new version did not start. Going back to ${PREVIOUS:0:7}..." >&2
  docker compose logs --tail 40 app >&2 || true
  git reset --hard "$PREVIOUS"
  docker compose up -d --build --wait
  exit 1
fi
