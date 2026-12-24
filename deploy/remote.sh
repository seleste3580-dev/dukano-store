#!/usr/bin/env bash
# Installs or updates the store over SSH, run from your own computer:
#   ./deploy/remote.sh root@203.0.113.10 shop.example.com you@example.com   (first time)
#   ./deploy/remote.sh root@203.0.113.10                                    (update)
set -euo pipefail
HOST=${1:?Usage: $0 <user@server> [domain admin-email]}
DOMAIN=${2:-}
EMAIL=${3:-}
REPO=${REPO:-https://github.com/seleste3580-dev/dukano-store.git}
FOLDER=${FOLDER:-/opt/dukano-store}

ssh "$HOST" bash -s -- "$(printf '%q ' "$REPO" "$FOLDER" "$DOMAIN" "$EMAIL")" <<'REMOTE'
set -euo pipefail
eval "set -- $1"
REPO=$1 FOLDER=$2 DOMAIN=$3 EMAIL=$4
if [[ -f $FOLDER/.env ]]; then
  exec "$FOLDER/deploy/update.sh" </dev/null
fi
[[ -n $DOMAIN && -n $EMAIL ]] || { echo "First install: add your domain and admin email." >&2; exit 1; }
command -v git >/dev/null || { apt-get update && apt-get install -y git; } </dev/null
[[ -d $FOLDER/.git ]] || git clone "$REPO" "$FOLDER" </dev/null
exec "$FOLDER/deploy/install.sh" "$DOMAIN" "$EMAIL" </dev/null
REMOTE
