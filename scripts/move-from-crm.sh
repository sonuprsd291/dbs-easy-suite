#!/bin/bash
# Moves a DBS EasyCRM install onto DBS Easy Business Suite, in place, on the same server.
#
#   bash scripts/move-from-crm.sh [old CRM folder] [apps] [licence key]
#     old CRM folder  default: /opt/smb-crm
#     apps            comma-separated apps to switch on, default: crm  (e.g. crm,invoice)
#     licence key     the client's key from your Licences card. Without one, the apps stay locked until an
#                     admin adds it in Core settings (new leads and WhatsApp messages are still saved).
#
# Run it as root from the suite folder (e.g. /opt/dbs-suite) after cloning it.
# What it does:
#   1. Copies the CRM's settings file (.env): same port, same keys, same web address.
#   2. Builds the suite while the CRM keeps running.
#   3. Stops the CRM (a minute or two of downtime), copies its database and attachments.
#   4. Starts the suite; on first start it imports everything: team (same passwords), pipeline,
#      leads, notes, activity, tasks, contacts, templates, automations, WhatsApp chats, connections.
#   5. Switches the updater over. The CRM's data is left untouched, so you can go back any time.
# WhatsApp, Meta lead forms and website forms keep working: the address and port don't change.
set -euo pipefail

NEW="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OLD="${1:-/opt/smb-crm}"
APPS="${2:-crm}"
LICENCE="$(printf '%s' "${3:-${LICENCE_KEY:-}}" | tr -d '[:space:]')"
if [ -n "$LICENCE" ] && ! printf '%s' "$LICENCE" | grep -Eq '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'; then
  echo "That licence key doesn't look right (it should be one long line with a single dot). Paste it again, in quotes." >&2; exit 1
fi
say() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mStopped: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run this as root (sudo bash scripts/move-from-crm.sh)"
command -v docker >/dev/null || die "Docker isn't installed"
OLD="$(cd "$OLD" 2>/dev/null && pwd)" || die "no CRM folder at ${1:-/opt/smb-crm}. Pass its path: bash scripts/move-from-crm.sh /path/to/crm"
[ "$OLD" != "$NEW" ] || die "run this from the suite's own folder, not the CRM's"
[ -f "$OLD/docker-compose.yml" ] || die "$OLD doesn't look like a CRM install (no docker-compose.yml)"
[ -f "$NEW/docker-compose.yml" ] || die "$NEW doesn't look like the suite"

dc_old() { (cd "$OLD" && docker compose "$@"); }
dc_new() { (cd "$NEW" && docker compose "$@"); }
mount_of() { docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$1"; }

OLD_C="$(dc_old ps -aq crm | head -1)"
[ -n "$OLD_C" ] || die "couldn't find the CRM's container in $OLD (is it installed with docker compose?)"
OLD_VOL="$(mount_of "$OLD_C")"
[ -n "$OLD_VOL" ] || die "couldn't find the CRM's data volume"
echo "CRM folder: $OLD   container: $(docker inspect -f '{{.Name}}' "$OLD_C" | tr -d /)   data: $OLD_VOL"

# Refuse to import into a suite that already has data (use Core settings → Move from DBS CRM for that)
if [ -n "$(dc_new ps -aq crm 2>/dev/null | head -1)" ]; then
  NEW_VOL="$(mount_of "$(dc_new ps -aq crm | head -1)")"
  if docker run --rm -v "$NEW_VOL":/d:ro alpine test -s /d/crm.db 2>/dev/null; then
    # Left by an earlier run of this script that went back to the CRM: start over with fresh data
    if docker run --rm -v "$NEW_VOL":/d:ro alpine sh -c 'ls /d/imports/crm-moved-*.done' >/dev/null 2>&1 && [ ! -f "$NEW/.moved" ]; then
      echo "Clearing the suite's copy from the earlier attempt (the CRM has had new activity since)."
      dc_new down -v >/dev/null 2>&1 || true
    else
      die "this suite already has a database. To merge a CRM into a suite that's in use, use Core settings → Data → Move from DBS CRM instead."
    fi
  fi
fi

say "1/6  Settings (.env)"
if [ -f "$NEW/.env" ]; then echo "Keeping the suite's existing .env"; else
  cp "$OLD/.env" "$NEW/.env" 2>/dev/null || touch "$NEW/.env"
  # The old product name was a default, not the client's brand
  sed -i -E '/^NEXT_PUBLIC_BRAND_NAME=("?)DBS ?EasyCRM\1$/d' "$NEW/.env"
  # The old CRM's update channel isn't the suite's
  sed -i '/^CRM_UPDATE_CHANNEL=/d' "$NEW/.env"
  chmod 600 "$NEW/.env"; echo "Copied from $OLD/.env"
fi
# Clients get published releases, not every change on main
if ! grep -q '^CRM_UPDATE_CHANNEL=' "$NEW/.env"; then
  [ -z "$(tail -c1 "$NEW/.env")" ] || echo >> "$NEW/.env"
  echo "CRM_UPDATE_CHANNEL=release" >> "$NEW/.env"
fi

say "2/6  Building the suite (the CRM keeps running; this takes a few minutes)"
dc_new build
dc_new create crm >/dev/null
NEW_C="$(dc_new ps -aq crm | head -1)"
NEW_VOL="$(mount_of "$NEW_C")"
[ -n "$NEW_VOL" ] || die "couldn't create the suite's data volume"

say "3/6  Stopping the CRM"
dc_old stop
# Its own updater must not start it again
for f in /etc/cron.d/*-updater /etc/cron.d/crm-updater; do
  if [ -f "$f" ] && grep -q "$OLD/scripts/crm-updater.sh" "$f"; then rm -f "$f"; echo "Removed the CRM's updater ($f)"; fi
done

say "4/6  Copying the database and attachments"
# A consistent copy (includes anything still in the write-ahead log), using the suite image's SQLite
IMG="$(docker inspect -f '{{.Config.Image}}' "$NEW_C")"
docker run --rm --entrypoint "" -v "$OLD_VOL":/from -v "$NEW_VOL":/data "$IMG" node -e '
  const D = require("better-sqlite3"); const fs = require("fs");
  fs.mkdirSync("/data/imports", { recursive: true });
  const db = new D("/from/crm.db", { fileMustExist: true });
  db.backup("/data/imports/crm-import-onstartup.db").then(() => { db.close(); console.log("Database copied"); }).catch((e) => { console.error(e); process.exit(1); });
' || { dc_old start; die "couldn't copy the CRM database; the CRM was started again"; }
APPS_JSON="[$(echo "$APPS" | tr ',' '\n' | sed 's/[^a-z]//g' | { grep -v '^$' || true; } | sed 's/.*/"&"/' | paste -sd,)]"
docker run --rm -v "$OLD_VOL":/from:ro -v "$NEW_VOL":/to alpine sh -ec "
  mkdir -p /to/uploads
  if [ -d /from/uploads ]; then cp -an /from/uploads/. /to/uploads/; fi
  echo '$APPS_JSON' > /to/imports/onstartup-apps.json
  [ -n '$LICENCE' ] && printf '%s' '$LICENCE' > /to/imports/onstartup-licence.txt
  chown -R 1000:1000 /to
  echo \"Attachments copied: \$(ls /to/uploads | wc -l)\"
" || { dc_old start; die "couldn't copy the CRM's uploads; the CRM was started again"; }

say "5/6  Starting the suite (it imports the CRM on first start)"
dc_new up -d
PORT="$({ grep -E '^CRM_PORT=' "$NEW/.env" || true; } | tail -1 | cut -d= -f2 | tr -d '"[:space:]')"; PORT="${PORT:-3000}"
ok=0; code=""
for _ in $(seq 1 100); do # up to about 5 minutes: a big CRM takes a while to import
  code="$(curl -sS -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/public-config" 2>/dev/null || true)"
  if [ "$code" = 200 ]; then ok=1; break; fi; sleep 3
done
RESULT="$(docker run --rm -v "$NEW_VOL":/d:ro alpine cat /d/imports/onstartup-result.json 2>/dev/null || true)"
if [ "$ok" != 1 ] || ! printf '%s' "$RESULT" | grep -q '"ok": true'; then
  echo "$RESULT"
  echo "Last answer from the suite on port $PORT: ${code:-none}"
  dc_new logs --tail 40 || true
  echo "Going back to the CRM…"
  dc_new stop; dc_old start
  die "the suite didn't start cleanly. The CRM is running again, nothing was lost. Send the lines above (and: docker compose logs --tail 80) to support."
fi
printf '%s\n' "$RESULT" | { grep -E '"(label|added|matched)"' || true; } | paste - - - | sed -E 's/[",]//g; s/ +/ /g; s/^ */   /' || true

touch "$NEW/.moved"

say "6/6  Updates"
bash "$NEW/scripts/install-updater.sh" >/dev/null 2>&1 && echo "The Update now button in Core settings is ready." \
  || echo "Run scripts/setup-deploy-key.sh, then scripts/install-updater.sh, to turn on in-app updates."

cat <<EOF

Done. Same address, same logins (everyone signs in again once).
Apps switched on: $APPS  (turn others on in Core settings → Workspace → Products).
$(if [ -n "$LICENCE" ]; then printf '%s' "$RESULT" | grep -o '"Licence[^"]*"' | tr -d '"' || true; echo "The apps unlock within a minute, once the licence is checked."; \
  else echo "No licence key was given: the apps stay locked until an admin adds one in Core settings → Workspace → Licence."; echo "New leads and WhatsApp messages are still saved meanwhile."; fi)
The old CRM is stopped but untouched in $OLD. To go back:
   cd $NEW && docker compose stop && cd $OLD && docker compose start
Once you're happy (give it a week), you can remove it:  cd $OLD && docker compose down
EOF
