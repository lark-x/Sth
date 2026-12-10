#!/bin/bash
set -euo pipefail

export PATH="/opt/homebrew/opt/node@24/bin:/usr/local/opt/node@24/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
APP_ROOT="${STH_APP_ROOT:-$HOME/Applications/sth}"
ENV_FILE="${STH_ENV_FILE:-$HOME/.config/sth/workspace.env}"

if [[ ! -r "$ENV_FILE" ]]; then
  printf 'Sth environment file is not readable: %s\n' "$ENV_FILE" >&2
  exit 1
fi

# Keep the file outside the repository and mode 600; it contains the web password.
# Create it once with: mkdir -p "$(dirname "$ENV_FILE")" && touch "$ENV_FILE" && chmod 600 "$ENV_FILE"
# Tunnel-only configurations should leave STH_LAN_ORIGIN unset or commented out.
set -a
source "$ENV_FILE"
set +a

cd "$APP_ROOT"
exec npm start
