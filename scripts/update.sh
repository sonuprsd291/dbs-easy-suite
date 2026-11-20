#!/bin/bash
# Update this install safely.
#   scripts/update.sh            -> newest release (highest vX.Y.Z tag), or main if there are no releases
#   scripts/update.sh v1.2.3     -> a specific release (also how you roll back)
#   scripts/update.sh main       -> latest development code (not for client installs)
# Steps: check for local edits -> fetch -> back up the database -> switch version -> rebuild -> health check.
# Also used by the one-click "Update now" button (scripts/crm-updater.sh).
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

env_val() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | sed -E 's/[[:space:]]+#.*$//; s/^"(.*)"$/\1/'; }

main() {
  local want="${1:-}" prev name port ok=0
  command -v git >/dev/null && command -v docker >/dev/null || { echo "git and docker are required."; return 1; }

  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    echo "This folder has local edits, so updating could overwrite them:"; git status --short --untracked-files=no
    echo "Undo or save them (git stash), then run this again."; return 1
  fi

  echo "Checking GitHub…"
  if ! git fetch -q --tags origin; then
    echo "Could not reach GitHub. For a private repo run: bash scripts/setup-deploy-key.sh"; return 1
  fi
  [ -n "$want" ] || want="$(git tag -l 'v[0-9]*' --sort=-v:refname | head -1)"
  [ -n "$want" ] || want=main   # no releases yet: follow main
  if [ "$want" != main ] && ! git rev-parse -q --verify "refs/tags/$want" >/dev/null; then echo "There is no release called $want."; return 1; fi

  prev="$(git describe --tags --always)"
  echo "Current: $prev   Target: $want"

  # Back up the database first (same folder and name format as the in-app backups, so it shows in Settings → Data & logs)
  if [ -n "$(docker compose ps -q crm 2>/dev/null)" ]; then
    name="crm-$(date -u +%Y%m%d-%H%M).db"
    echo "Backing up the database ($name)…"
    if ! docker compose exec -T -u node -e BK="$name" crm node -e '
      const D=require("better-sqlite3"),p=require("path"),fs=require("fs");
      const dir=process.env.BACKUP_DIR||p.join(p.dirname(process.env.DB_PATH),"backups");
      fs.mkdirSync(dir,{recursive:true});
      new D(process.env.DB_PATH).backup(p.join(dir,process.env.BK)).then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)});'; then
      echo "Backup failed, so nothing was changed."; return 1
    fi
  else
    echo "The app isn't running, so there is nothing to back up. Continuing."
  fi

  if [ "$want" = main ]; then
    git checkout -q main && git pull -q --ff-only origin main || { echo "Could not update main."; return 1; }
  else
    git checkout -q "$want" || { echo "Could not switch to $want."; return 1; }
  fi

  echo "Building (a few minutes)…"
  docker compose up -d --build || { echo "Build failed. Go back with: bash scripts/update.sh $prev"; return 1; }

  port="$(env_val CRM_PORT)"; port="${port:-3000}"
  if command -v curl >/dev/null; then
    for _ in $(seq 1 40); do
      curl -fsS -m 3 "http://127.0.0.1:$port/api/public-config" >/dev/null 2>&1 && { ok=1; break; }
      sleep 3
    done
    [ "$ok" = 1 ] || { echo "The app did not answer after the update. Logs: docker compose logs --tail 50 crm"; echo "Go back with: bash scripts/update.sh $prev"; return 1; }
  fi
  echo "Done. Now on $(git describe --tags --always) (was $prev)."
}

# Everything runs inside a function so switching versions can't change this script while it is running
main "$@"; exit $?
