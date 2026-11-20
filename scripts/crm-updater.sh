#!/bin/bash
# Host-side updater for DBS EasyCRM. Runs every minute from cron (see scripts/install-updater.sh).
# - Checks GitHub and writes updates/status.json for the app to show.
# - When an admin presses "Update now" the app drops updates/request; this script then runs scripts/update.sh
#   (back up, switch version, rebuild, health check). The app container never gets access to Docker.
# Channel (set CRM_UPDATE_CHANNEL in .env):
#   release follows the newest vX.Y.Z release tag. Use this for client installs.
#   main    follows the latest commits on main (your own instance).
# Unset: release if the repo has release tags, otherwise main.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
U="$ROOT/updates"
mkdir -p "$U"; chown "$(stat -c %u:%g "$ROOT")" "$U" 2>/dev/null || true; chmod 777 "$U"
exec 9>"$U/.lock"; flock -n 9 || exit 0

esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr -d '\r' | tr '\n' ' '; }
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
channel() {
  local c; c="$(grep -E '^CRM_UPDATE_CHANNEL=' .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"[:space:]')"
  if [ -z "$c" ]; then if [ -n "$(git tag -l 'v[0-9]*' | head -1)" ]; then c=release; else c=main; fi; fi
  echo "$c"
}

write_status() { # state, message
  local cur sub behind=0 list="" target="" msg="${2:-}"
  cur="$(git describe --tags --always 2>/dev/null)"
  sub="$(git log -1 --format=%s 2>/dev/null)"
  if ! git fetch -q --tags origin 2>/dev/null; then
    [ "$1" = idle ] && msg="Couldn't check GitHub for updates. Run scripts/setup-deploy-key.sh on the server."
  elif [ "$(channel)" = main ]; then
    target="@{u}"
  else
    target="$(git tag -l 'v[0-9]*' --sort=-v:refname | head -1)"
  fi
  # Only offer a target that is genuinely ahead of what is installed
  if [ -n "$target" ] && git merge-base --is-ancestor HEAD "$target" 2>/dev/null; then
    behind="$(git rev-list --count "HEAD..$target" 2>/dev/null || echo 0)"
    if [ "${behind:-0}" -gt 0 ]; then
      while IFS= read -r line; do list="$list\"$(esc "$line")\","; done < <(git log --format=%s "HEAD..$target" 2>/dev/null | head -15)
      list="${list%,}"
    fi
  fi
  printf '{"state":"%s","message":"%s","current":"%s","currentSubject":"%s","behind":%s,"changes":[%s],"checkedAt":"%s"}\n' \
    "$1" "$(esc "$msg")" "$(esc "$cur")" "$(esc "$sub")" "${behind:-0}" "$list" "$(now)" > "$U/status.json.tmp" && mv "$U/status.json.tmp" "$U/status.json"
  chmod 644 "$U/status.json"
}

main() {
  if [ -f "$U/request" ]; then
    rm -f "$U/request"
    write_status updating "Backing up and updating…"
    local arg="" ok=0
    [ "$(channel)" = main ] && arg="main"
    {
      echo "== $(now) update started"
      if bash "$ROOT/scripts/update.sh" $arg; then echo "== $(now) update finished"; ok=1; else echo "== $(now) update FAILED"; fi
    } >> "$U/update.log" 2>&1
    if [ "$ok" = 1 ]; then write_status done "Updated"; else write_status failed "The update didn't finish. Nothing was lost; see updates/update.log on the server."; fi
  else
    write_status idle ""
  fi
}

# Everything runs inside a function so an update can't rewrite this script while it is running
main; exit 0
