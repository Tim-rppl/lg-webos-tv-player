#!/usr/bin/env bash
# LG webOS Developer Mode auto-renewal script (macOS / Linux)
# Reads session token from ~/.config/webos-devmode/token (never commit your token!)
#
# First-time setup:
#   mkdir -p ~/.config/webos-devmode
#   ares-novacom --device tv --run "cat /var/luna/preferences/devmode_enabled" > ~/.config/webos-devmode/token
#   chmod 600 ~/.config/webos-devmode/token
#
# The session lasts about 999 hours (older Developer Mode versions: 50), so
# weekly is plenty. Cron example (Mondays at 09:00):
#   0 9 * * 1 /path/to/tools/renew-devmode.sh

set -euo pipefail

CONFIG_DIR="${WEBOS_DEVMODE_DIR:-$HOME/.config/webos-devmode}"
TOKEN_FILE="$CONFIG_DIR/token"
LOG_FILE="$CONFIG_DIR/renew.log"
mkdir -p "$CONFIG_DIR"

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" | tee -a "$LOG_FILE"
}

if [ ! -f "$TOKEN_FILE" ]; then
  log "ERROR: Token file not found at $TOKEN_FILE"
  exit 1
fi

TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"
if [ -z "$TOKEN" ]; then
  log "ERROR: Token file $TOKEN_FILE is empty"
  exit 1
fi

URL="https://developer.lge.com/secure/ResetDevModeSession.dev?sessionToken=${TOKEN}"
RESP="$(curl -fsSL --max-time 15 "$URL" 2>&1)" || {
  log "ERROR: Renewal request failed: $RESP"
  exit 1
}

if echo "$RESP" | grep -q '"result":"ok"'; then
  log "OK: DevMode session renewed successfully ($RESP)"
else
  log "WARN: Unexpected response from LG server: $RESP"
fi
