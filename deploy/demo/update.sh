#!/bin/bash
# Pulls the latest code and rebuilds the demo, then resets it so the sample data matches the new version.
#   sudo bash deploy/demo/update.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
sudo -u "$(stat -c %U .git)" git pull --ff-only
docker compose -p dbs-demo up -d --build
bash deploy/demo/reset.sh
