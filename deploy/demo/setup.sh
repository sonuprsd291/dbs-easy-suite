#!/bin/bash
# One-time setup of the public demo on a fresh Ubuntu 22.04/24.04 server (built for Oracle Cloud Always Free, ARM or x86).
# Run from the cloned repo:   sudo bash deploy/demo/setup.sh
# Safe to run again: it keeps the existing .env and only redoes what is missing.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo bash deploy/demo/setup.sh"; exit 1; }
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$APP"
ask() { local v; read -r -p "$1 [$2]: " v; echo "${v:-$2}"; }

echo "== Demo setup in $APP"
if [ ! -f .env ]; then
  DOMAIN="$(ask "Demo address" "demo.digitalbrandingstudio.com")"
  CERT_EMAIL="$(ask "Email for the HTTPS certificate notices" "")"
  ADMIN_EMAIL="$(ask "Private admin login email" "admin@${DOMAIN#*.}")"
  ADMIN_PASSWORD="Dbs$(openssl rand -hex 6)!A"
  cat > .env <<ENV
# Public demo settings (deploy/demo). Change and run:  sudo docker compose -p dbs-demo up -d
DOMAIN=$DOMAIN
CERT_EMAIL=$CERT_EMAIL
APP_URL=https://$DOMAIN
CRM_PORT=3100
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

echo "== India time, so the nightly reset runs at 3 am IST"
timedatectl set-timezone Asia/Kolkata || true

echo "== Docker"
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
systemctl enable --now docker

echo "== Nginx and Certbot"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx certbot python3-certbot-nginx iptables-persistent >/dev/null

echo "== Open ports 80 and 443 (Oracle's Ubuntu image blocks them in iptables)"
for p in 80 443; do
  iptables -C INPUT -p tcp --dport $p -m state --state NEW -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -m state --state NEW -j ACCEPT
done
netfilter-persistent save >/dev/null

echo "== Build and start the demo (first build takes 5-10 minutes)"
docker compose -p dbs-demo up -d --build

echo "== Nginx site for $DOMAIN"
cat > /etc/nginx/sites-available/dbs-demo <<NGX
server {
    listen 80;
    server_name $DOMAIN;
    client_max_body_size 25m;
    location / {
        proxy_pass http://127.0.0.1:${CRM_PORT:-3100};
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
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "== Nightly reset at 3 am"
chmod +x "$APP/deploy/demo/reset.sh"
echo "0 3 * * * root $APP/deploy/demo/reset.sh >> /var/log/dbs-demo-reset.log 2>&1" > /etc/cron.d/dbs-demo

echo "== HTTPS certificate"
if [ -n "${CERT_EMAIL:-}" ]; then MAIL=(-m "$CERT_EMAIL"); else MAIL=(--register-unsafely-without-email); fi
if certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect "${MAIL[@]}"; then
  echo "Done: https://$DOMAIN"
else
  echo "Certificate not issued yet. Check that the DNS A record for $DOMAIN points to this server, then run:"
  echo "  sudo certbot --nginx -d $DOMAIN --redirect"
fi
[ -n "${DEMO_LICENCE_KEY:-}" ] || echo "Note: no DEMO_LICENCE_KEY in .env yet, so only the CRM is unlocked. Add it, then: sudo docker compose -p dbs-demo up -d"
