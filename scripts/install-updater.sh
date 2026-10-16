#!/bin/bash
# One-time setup on the server (run as root from the CRM folder):  sudo bash scripts/install-updater.sh
set -e
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
chmod +x "$ROOT/scripts/crm-updater.sh"
echo "* * * * * root $ROOT/scripts/crm-updater.sh >> $ROOT/updates-cron.log 2>&1" > /etc/cron.d/crm-updater
chmod 644 /etc/cron.d/crm-updater
"$ROOT/scripts/crm-updater.sh"
echo "Installed. Check Settings → General in the CRM; it should now show \"Update now\" when there is something new."
