#!/bin/bash
# Read-only health check of an install. Run from the CRM folder before and after an update:
#   bash scripts/doctor.sh
# Changes nothing and never prints secret values.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
bad=0
ok()   { echo "  ✓ $*"; }
warn() { echo "  ! $*"; }
fail() { echo "  ✗ $*"; bad=1; }
env_val() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | sed -E 's/[[:space:]]+#.*$//; s/^"(.*)"$/\1/'; }

echo "Version"
if git rev-parse --git-dir >/dev/null 2>&1; then
  ok "running $(git describe --tags --always)"
  [ -z "$(git status --porcelain --untracked-files=no)" ] && ok "no local edits" || fail "local edits in this folder (updates will refuse to run): git status"
  git symbolic-ref -q HEAD >/dev/null && warn "on a branch ($(git branch --show-current)); client installs should sit on a release tag (bash scripts/update.sh)"
  if timeout 20 git ls-remote --exit-code origin HEAD >/dev/null 2>&1; then ok "can reach GitHub"
  else fail "cannot reach GitHub (private repo needs a deploy key): bash scripts/setup-deploy-key.sh"; fi
else fail "not a git checkout"; fi

echo "Settings (.env)"
if [ -f .env ]; then
  ok ".env found"
  app="$(env_val APP_URL)"
  case "$app" in https://*) ok "APP_URL is $app" ;; "") fail "APP_URL is empty (links in emails will be wrong)" ;; *) warn "APP_URL is $app (use https://)" ;; esac
  [ -n "$(env_val NEXT_PUBLIC_BRAND_NAME)" ] || warn "NEXT_PUBLIC_BRAND_NAME not set (default brand shows)"
else
  [ -f .env.local ] && fail "found .env.local but Docker reads .env: rename it" || fail ".env missing"
fi

echo "Docker"
if command -v docker >/dev/null && docker compose version >/dev/null 2>&1; then
  ok "docker compose available"
  if [ -n "$(docker compose ps -q crm 2>/dev/null)" ]; then
    ok "container: $(docker compose ps crm --format '{{.Status}}' 2>/dev/null | head -1)"
    last="$(docker compose exec -T crm sh -c 'ls -1 "$(dirname "$DB_PATH")/backups" 2>/dev/null | tail -1' 2>/dev/null | tr -d '\r')"
    [ -n "$last" ] && ok "latest backup: $last" || warn "no backups found yet (Settings → Data & logs → Back up now)"
  else fail "the crm container is not running: docker compose up -d"; fi
  docker volume ls -q | grep -q "crm-data$" && ok "data volume exists (database survives rebuilds)" || fail "data volume not found"
else fail "docker compose not installed"; fi
free_kb="$(df -Pk "$ROOT" | awk 'NR==2{print $4}')"
[ "${free_kb:-0}" -gt 3000000 ] && ok "disk free: $((free_kb/1024/1024)) GB" || fail "less than 3 GB free: a rebuild may fail"

echo "App"
port="$(env_val CRM_PORT)"; port="${port:-3000}"
if command -v curl >/dev/null; then
  curl -fsS -m 5 "http://127.0.0.1:$port/api/public-config" >/dev/null 2>&1 && ok "answers on 127.0.0.1:$port" || fail "no answer on 127.0.0.1:$port"
  app="$(env_val APP_URL)"
  [ -n "$app" ] && { curl -fsS -m 8 "$app/api/public-config" >/dev/null 2>&1 && ok "reachable at $app" || fail "not reachable at $app (proxy, DNS or certificate)"; }
fi

echo "One-click updates"
if [ -f /etc/cron.d/crm-updater ]; then ok "updater installed"; else warn "not installed: sudo bash scripts/install-updater.sh"; fi

echo
[ "$bad" = 0 ] && echo "All good." || echo "Fix the ✗ items above."
exit "$bad"
