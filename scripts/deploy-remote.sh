#!/usr/bin/env bash
# Run on the Hetzner host after code sync. Preserves local env files.
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/jobnester}"
cd "$DEPLOY_DIR"

if [[ ! -f .env ]]; then
  echo "Missing $DEPLOY_DIR/.env — create it from .env.production.example before deploying." >&2
  exit 1
fi

COMPOSE=(docker compose -f compose.yaml -f compose.prod.yaml)
if grep -qE '^[[:space:]]*DOMAIN=[^[:space:]#]+' .env; then
  export CADDYFILE=./deploy/Caddyfile
  export CADDY_ADAPTER=caddyfile
  echo "DOMAIN set — enabling Caddy HTTPS edge (profile: https)"
else
  export CADDYFILE=./deploy/Caddyfile.ip
  export CADDY_ADAPTER=caddyfile
  echo "DOMAIN unset — Caddy serving HTTPS on the public IP"
fi

"${COMPOSE[@]}" --profile https config --quiet
"${COMPOSE[@]}" --profile https up -d --build --wait --wait-timeout 420
"${COMPOSE[@]}" --profile https ps
echo "Deployed $(date -u +%Y-%m-%dT%H:%M:%SZ)"
