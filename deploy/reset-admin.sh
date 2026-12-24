#!/usr/bin/env bash
# Creates an admin or resets a forgotten admin password: ./deploy/reset-admin.sh you@example.com
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T app node server/admin.js "${1:?Usage: $0 <email>}"
