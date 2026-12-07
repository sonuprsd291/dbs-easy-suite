#!/bin/bash
# One-time setup of the public demo. Works on a fresh server (e.g. Oracle Cloud) and on a server that already hosts
# other sites or client installs: it never removes or changes what is already there.
# Run from the cloned repo:   sudo bash deploy/demo/setup.sh
# Safe to run again: it keeps the existing .env and only redoes what is missing.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo bash deploy/demo/setup.sh"; exit 1; }
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$APP"
ask() { local v; read -r -p "$1 [$2]: " v; echo "${v:-$2}"; }
listening() { ss -ltnH "sport = :$1" 2>/dev/null | grep -q .; }

echo "== Demo setup in $APP"
if [ ! -f .env ]; then
  DOMAIN="$(ask "Demo address" "demo.digitalbrandingstudio.com")"
  CERT_EMAIL="$(ask "Email for the HTTPS certificate notices" "")"
  ADMIN_EMAIL="$(ask "Private admin login email" "admin@${DOMAIN#*.}")"
  ADMIN_PASSWORD="Dbs$(openssl rand -hex 6)!A"
  PORT=3100; while listening "$PORT"; do PORT=$((PORT + 1)); done # a port no other app on this server uses
  cat > .env <<ENV
# Public demo settings (deploy/demo). Change and run:  sudo docker compose -p dbs-demo up -d
DOMAIN=$DOMAIN
CERT_EMAIL=$CERT_EMAIL
APP_URL=https://$DOMAIN
CRM_PORT=$PORT
DEMO_MODE=1
DEMO_USER_EMAIL=demo@${DOMAIN#*.}
DEMO_USER_PASSWORD=Demo@12345
DEMO_CTA_URL=https://${DOMAIN#*.}/contact
# Licence from erp.marketingwithdbs.com (Settings → Licences), issued for $DOMAIN with every app
DEMO_LICENCE_KEY=
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_PASSWORD=$ADMIN_PASSWORD
NEXT_PUBLIC_BRAND_NAME="DBS Easy Business Suite"
NEXT_PUBLIC_BRAND_COLOR=#2563eb
ENV
  chmod 600 .env
  echo "Saved .env. Private admin login: $ADMIN_EMAIL / $ADMIN_PASSWORD  (also in $APP/.env)"
fi
set -a; . ./.env; set +a
PORT="${CRM_PORT:-3100}"

# What is already on this server decides what we add
WEB=none
if listening 80 || listening 443; then
  if systemctl is-active --quiet nginx 2>/dev/null; then WEB=nginx; else WEB=other; fi
fi
echo "== Web server already on this server: $WEB"

echo "== Docker"
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
systemctl enable --now docker >/dev/null 2>&1 || true

FREE_MB=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
if [ "$FREE_MB" -lt 1800 ]; then
  echo "Warning: only ${FREE_MB} MB of memory free. The build needs about 2 GB; if it fails, add swap or build when the server is quiet."
fi

echo "== Build and start the demo on 127.0.0.1:$PORT (first build takes 5-10 minutes)"
docker compose -p dbs-demo up -d --build

if [ "$WEB" = none ]; then
  echo "== Nginx (none installed yet)"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx >/dev/null
  WEB=nginx
  # Oracle's Ubuntu image blocks 80/443 in iptables; open them only on a server that had no web server before
  if iptables -S INPUT 2>/dev/null | grep -q -- "-j REJECT"; then
    for p in 80 443; do
      iptables -C INPUT -p tcp --dport $p -m state --state NEW -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -m state --state NEW -j ACCEPT
    done
    command -v netfilter-persistent >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq iptables-persistent >/dev/null
    netfilter-persistent save >/dev/null
  fi
fi

if [ "$WEB" = nginx ]; then
  echo "== Nginx site for $DOMAIN (other sites are left alone)"
  cat > /etc/nginx/sites-available/dbs-demo <<NGX
server {
    listen 80;
    server_name $DOMAIN;
    client_max_body_size 25m;
    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 120s;
    }
}
NGX
  ln -sf /etc/nginx/sites-available/dbs-demo /etc/nginx/sites-enabled/dbs-demo
  nginx -t && systemctl reload nginx

  echo "== HTTPS certificate"
  command -v certbot >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot python3-certbot-nginx >/dev/null
  if [ -n "${CERT_EMAIL:-}" ]; then MAIL=(-m "$CERT_EMAIL"); else MAIL=(--register-unsafely-without-email); fi
  if certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect "${MAIL[@]}"; then
    echo "HTTPS ready: https://$DOMAIN"
  else
    echo "Certificate not issued yet. Point the DNS A record for $DOMAIN at this server, then run:"
    echo "  sudo certbot --nginx -d $DOMAIN --redirect"
  fi
else
  echo
  echo "!! This server's web server is not Nginx (Apache, Caddy, Traefik, a control panel…), so it was left untouched."
  echo "   Add a site for $DOMAIN in it that reverse-proxies to http://127.0.0.1:$PORT (with HTTPS)."
fi

echo "== Nightly reset at 3 am India time (written in this server's own time zone; its clock is not changed)"
chmod +x "$APP/deploy/demo/reset.sh"
read -r MIN HOUR < <(date -d 'TZ="Asia/Kolkata" 03:00' +'%-M %-H')
echo "$MIN $HOUR * * * root $APP/deploy/demo/reset.sh >> /var/log/dbs-demo-reset.log 2>&1" > /etc/cron.d/dbs-demo

[ -n "${DEMO_LICENCE_KEY:-}" ] || echo "Note: no DEMO_LICENCE_KEY in .env yet, so only the CRM is unlocked. Add it, then: sudo docker compose -p dbs-demo up -d"
echo "Done."
