#!/bin/sh
set -eu

: "${DASHBOARD_USERNAME:?Set DASHBOARD_USERNAME in .env.local}"
: "${DASHBOARD_PASSWORD:?Set DASHBOARD_PASSWORD in .env.local}"
DASHBOARD_PASSWORD_HASH=$(printf '%s\n' "$DASHBOARD_PASSWORD" | caddy hash-password)
export DASHBOARD_PASSWORD_HASH
unset DASHBOARD_PASSWORD

exec caddy run --config /etc/caddy/Caddyfile
