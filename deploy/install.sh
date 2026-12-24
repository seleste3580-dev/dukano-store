#!/usr/bin/env bash
# First-time setup, run on the server from the project folder:
#   sudo ./deploy/install.sh shop.example.com you@example.com
set -euo pipefail
cd "$(dirname "$0")/.."

DOMAIN=${1:-}
EMAIL=${2:-}
if [[ ! $DOMAIN =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ || $EMAIL != *@*.* ]]; then
  echo "Usage: $0 <domain> <admin-email>" >&2
  exit 1
fi

if ! command -v docker >/dev/null; then
  echo "Installing Docker..."
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null || { echo "Docker Compose v2 is required." >&2; exit 1; }

if [[ -f .env ]]; then
  echo "Keeping the existing .env file."
else
  PROFILE=caddy
  if ss -ltnH '( sport = :80 or sport = :443 )' | grep -q .; then
    PROFILE=
    echo "Ports 80/443 are in use, so your existing web server will be used."
  fi
  PORT=8090
  while ss -ltnH "sport = :$PORT" | grep -q .; do PORT=$((PORT + 1)); done
  printf 'DOMAIN=%s\nAPP_PORT=%s\nCOMPOSE_PROFILES=%s\n' "$DOMAIN" "$PORT" "$PROFILE" > .env
fi
# shellcheck disable=SC1091
source .env

docker compose up -d --build --wait
docker compose exec -T app node server/admin.js "$EMAIL"

echo
if [[ -z ${COMPOSE_PROFILES:-} ]]; then
  cat <<EOF
Add this site to your existing web server, then reload it.

Caddy:
  $DOMAIN {
      reverse_proxy 127.0.0.1:$APP_PORT
  }

nginx (inside a server block that has HTTPS for $DOMAIN):
  client_max_body_size 6m;
  location / {
      proxy_pass http://127.0.0.1:$APP_PORT;
      proxy_set_header Host \$http_host;
      proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  }

EOF
fi
echo "Store: https://$DOMAIN"
echo "Admin: https://$DOMAIN/admin/"
echo "Save the admin password above. It is not shown again."
echo
echo "For daily backups, run 'crontab -e' and add:"
echo "  0 3 * * * $PWD/deploy/backup.sh"
