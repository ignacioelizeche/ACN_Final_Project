#!/usr/bin/env bash
# Installs or updates the alarm on the Pi. Safe to run again: it keeps the
# password, the event log and ~/.node-red/environment.
#
#   bash install.sh simulator     # no Arduino connected yet
#   bash install.sh arduino       # real board on USB
#
# Needs Node-RED, node-red-node-serialport and Caddy (see pi/README.md).
set -euo pipefail

MODE="${1:-}"
[[ "$MODE" == simulator || "$MODE" == arduino ]] || { echo "Usage: bash install.sh simulator|arduino"; exit 1; }
[[ $EUID -ne 0 ]] || { echo "Run it as your normal user, not with sudo."; exit 1; }

SRC="$(cd "$(dirname "$0")/.." && pwd)"
ALARM="$HOME/alarm"
NR="$HOME/.node-red"
ENV_FILE="$NR/environment"
STAMP="$(date +%Y%m%d-%H%M%S)"

for tool in node node-red caddy; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool. Install it first (see pi/README.md)."; exit 1; }
done
[[ -d "$NR/node_modules/node-red-node-serialport" ]] || { echo "Missing: node-red-node-serialport"; exit 1; }

echo "Copying files to $ALARM"
mkdir -p "$ALARM"
chmod 700 "$ALARM" "$NR"
rm -rf "$ALARM/web" "$ALARM/security" "$ALARM/tools"
cp -R "$SRC/web" "$SRC/security" "$SRC/tools" "$ALARM/"

for f in settings.js flows.json; do
  [[ -f "$NR/$f" ]] && cp -p "$NR/$f" "$NR/$f.backup-$STAMP"
done
cp "$SRC/deploy/settings.js" "$NR/settings.js"
cp "$SRC/flows.json" "$NR/flows.json"

# The Node-RED installer may have created this file already, so add only the
# settings that are missing.
[[ -f "$ENV_FILE" ]] || ( umask 077; : > "$ENV_FILE" )
chmod 600 "$ENV_FILE"
[[ -z "$(tail -c1 "$ENV_FILE")" ]] || echo >> "$ENV_FILE"
while IFS= read -r line; do
  key="${line%%=*}"
  grep -q "^$key=" "$ENV_FILE" || echo "${line//\/home\/pi/$HOME}" >> "$ENV_FILE"
done < <(grep '^[A-Z]' "$SRC/deploy/environment.example")
set_env() { sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; }
if grep -q '^ALARM_CREDENTIAL_SECRET=$' "$ENV_FILE"; then
  set_env ALARM_CREDENTIAL_SECRET "$(node -p 'require("crypto").randomBytes(32).toString("hex")')"
fi

if [[ "$MODE" == simulator ]]; then
  set_env SERIAL_PORT /tmp/ttyALARM
  set_env EXIT_DELAY_S 3
  sed -e "s|__USER__|$USER|g" -e "s|__ALARM_DIR__|$ALARM|g" "$SRC/deploy/alarm-simulator.service" |
    sudo tee /etc/systemd/system/alarm-simulator.service >/dev/null
  sudo systemctl daemon-reload
  sudo systemctl enable alarm-simulator.service
  sudo systemctl restart alarm-simulator.service
else
  sudo systemctl disable --now alarm-simulator.service 2>/dev/null || true
  # The by-id name stays the same if the board moves to another USB port.
  PORT="$(ls /dev/serial/by-id/* 2>/dev/null | head -1 || true)"
  [[ -n "$PORT" ]] || { echo "No Arduino found on USB."; exit 1; }
  echo "Arduino: $PORT"
  set_env SERIAL_PORT "$PORT"
  set_env EXIT_DELAY_S 10
  id -nG "$USER" | grep -qw dialout || sudo usermod -aG dialout "$USER"
fi

[[ -f /etc/caddy/Caddyfile ]] && sudo cp -p /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.backup-$STAMP"
sudo cp "$SRC/deploy/Caddyfile" /etc/caddy/Caddyfile
sudo caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null
sudo systemctl enable caddy nodered
sudo systemctl restart nodered caddy

[[ -f "$ALARM/password.hash" ]] || echo "Next: node ~/alarm/security/set-password.js ~/alarm/password.hash"
grep -q '^TELEGRAM_TOKEN=.' "$ENV_FILE" || echo "Telegram is off. To connect it: node ~/alarm/security/set-telegram.js ~/.node-red/environment"
echo "Done."
