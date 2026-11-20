#!/bin/bash
# One-time setup on the server (run as root from the app folder):  sudo bash scripts/install-updater.sh
# Each app folder gets its own cron file, so several apps on one server update independently.
set -e
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NAME="$(basename "$ROOT" | tr -c "A-Za-z0-9_\n-" "_")"
CRON="/etc/cron.d/${NAME}-updater"
# An older install of this same folder used the shared name; move it over (never touch another folder's)
if [ -f /etc/cron.d/crm-updater ] && grep -q "$ROOT/scripts/crm-updater.sh" /etc/cron.d/crm-updater; then rm -f /etc/cron.d/crm-updater; fi
chmod +x "$ROOT/scripts/crm-updater.sh" "$ROOT/scripts/update.sh"
echo "* * * * * root $ROOT/scripts/crm-updater.sh >> $ROOT/updates-cron.log 2>&1" > "$CRON"
chmod 644 "$CRON"
"$ROOT/scripts/crm-updater.sh"
echo "Installed ($CRON). The app's Update screen now shows \"Update now\" when there is something new."
