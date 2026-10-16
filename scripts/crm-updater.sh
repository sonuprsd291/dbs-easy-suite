#!/bin/bash
# Host-side updater for DBS EasyCRM. Runs every minute from cron (see scripts/install-updater.sh).
# - Checks GitHub for new commits and writes updates/status.json for the app to show.
# - When an admin presses "Update now" the app drops updates/request; this script then runs
#   git pull + docker compose up -d --build. The app container never gets access to Docker.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
U="$ROOT/updates"
mkdir -p "$U"; chown "$(stat -c %u:%g "$ROOT")" "$U" 2>/dev/null || true; chmod 777 "$U"
exec 9>"$U/.lock"; flock -n 9 || exit 0

esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr -d '\r' | tr '\n' ' '; }
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

write_status() { # state, message
  local cur sub behind list=""
  cur="$(git rev-parse --short HEAD 2>/dev/null)"
  sub="$(git log -1 --format=%s 2>/dev/null)"
  git fetch -q origin 2>/dev/null
  behind="$(git rev-list --count HEAD..@{u} 2>/dev/null || echo 0)"
  if [ "${behind:-0}" -gt 0 ]; then
    while IFS= read -r line; do list="$list\"$(esc "$line")\","; done < <(git log --format=%s HEAD..@{u} 2>/dev/null | head -15)
    list="${list%,}"
  fi
  printf '{"state":"%s","message":"%s","current":"%s","currentSubject":"%s","behind":%s,"changes":[%s],"checkedAt":"%s"}\n' \
    "$1" "$(esc "${2:-}")" "$cur" "$(esc "$sub")" "${behind:-0}" "$list" "$(now)" > "$U/status.json.tmp" && mv "$U/status.json.tmp" "$U/status.json"
  chmod 644 "$U/status.json"
}

if [ -f "$U/request" ]; then
  rm -f "$U/request"
  write_status updating "Downloading the update…"
  {
    echo "== $(now) update started"
    if git pull --ff-only && docker compose up -d --build; then
      echo "== $(now) update finished"; ok=1
    else
      echo "== $(now) update FAILED"; ok=0
    fi
  } >> "$U/update.log" 2>&1
  if [ "${ok:-0}" = 1 ]; then write_status done "Updated"; else write_status failed "The update didn't finish. See updates/update.log on the server."; fi
else
  write_status idle ""
fi
