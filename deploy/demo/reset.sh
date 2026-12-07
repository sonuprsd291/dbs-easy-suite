#!/bin/bash
# Puts the demo back to fresh sample data: wipes its database; the next start loads the sample business again.
# Runs nightly from /etc/cron.d/dbs-demo. Run by hand any time:  sudo bash deploy/demo/reset.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
set -a; . ./.env; set +a
echo "$(date '+%F %T') resetting demo"
docker compose -p dbs-demo stop crm
docker compose -p dbs-demo run --rm --no-deps --entrypoint sh crm -c 'rm -rf /data/crm.db /data/crm.db-wal /data/crm.db-shm /data/uploads'
docker compose -p dbs-demo up -d crm
# The sample data is loaded on start; open the login page once so the server is warm for the first visitor
for i in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:${CRM_PORT:-3100}/login" && break; sleep 2; done
echo "$(date '+%F %T') done"
