# Setting up DBS Easy Business Suite for a client

Goal: a fresh, separate CRM for the client on their server and domain, branded as theirs. One instance per client: own domain, database, admin, WhatsApp and Meta credentials. Never copy another install's `/data` (it holds that business's leads, users and tokens).

Rules: secrets go in the server's `.env` or in Settings inside the app, never in git, chat or screenshots. Back up before every update (`scripts/update.sh` does it for you). Confirm the domain before touching DNS or an existing site on the server.

## What to collect first
- Server access (SSH), OS, whether Docker and Docker Compose are installed.
- Domain or subdomain (`crm.clientdomain.com`) and who controls its DNS.
- What already runs there: reverse proxy (Nginx, Traefik, Caddy, Hostinger panel), whether port 3000 is free.
- Brand name, brand colour (hex), logo.
- First admin name and email.
- Later, for integrations: WhatsApp Cloud API phone number ID and token, Meta app and Lead Ads page, Google Ads details, SMTP details.

## Install
1. **Inspect the server** (read only): `docker --version`, `docker compose version`, `docker ps`, `ss -tlnp`, `df -h`, `free -m`. Minimum 1 vCPU, 1 GB RAM (2 GB comfortable), 5 GB free disk.
2. **Install Docker** if missing (official repo, then the `docker compose` plugin).
3. **Get the code.** The repo is private, so the server uses a read-only deploy key:
   ```bash
   ssh-keygen -t ed25519 -N "" -f ~/.ssh/deploy_dbs-suite      # then add the .pub as a read-only Deploy key on GitHub
   GIT_SSH_COMMAND="ssh -i ~/.ssh/deploy_dbs-suite -o IdentitiesOnly=yes" git clone git@github.com:sonuprsd291/dbs-easy-suite.git /opt/dbs-suite
   cd /opt/dbs-suite && bash scripts/setup-deploy-key.sh        # points this folder at the key so updates work later
   ```
4. **Install a release, not `main`:** `bash scripts/update.sh` switches to the newest `vX.Y.Z` tag. (Use a specific one with `bash scripts/update.sh v1.2.3`.)
5. **Create `.env`** next to `docker-compose.yml` (Compose reads `.env`, not `.env.local`; start from `.env.local.example`):
   ```env
   APP_URL=https://crm.clientdomain.com
   ADMIN_EMAIL=owner@clientdomain.com
   ADMIN_NAME=Owner
   ADMIN_PASSWORD=          # optional: leave blank and create the admin at /setup
   NEXT_PUBLIC_BRAND_NAME=Client Name CRM
   NEXT_PUBLIC_BRAND_COLOR=#hex
   DEFAULT_COUNTRY_CODE=91
   CRM_PORT=3000            # change if 3000 is taken
   ```
   `SESSION_SECRET` can stay blank (generated once and kept in `/data`). `NEXT_PUBLIC_*` values are baked in at build time, so changing them needs a rebuild; day-to-day branding is editable in Settings.
6. **Start:** `docker compose up -d --build` (first build takes a few minutes).
7. **Reverse proxy and HTTPS.** The app listens only on `127.0.0.1:${CRM_PORT}`. Nginx: proxy to `http://127.0.0.1:3000`, set `Host` and `X-Real-IP`, add `client_max_body_size 20m;`, then `certbot --nginx -d crm.clientdomain.com`. HTTPS is required for phone install and push notifications.
8. **Create the admin immediately** by opening the URL (until an admin exists, anyone could claim `/setup`).
9. **One-click updates:** `sudo bash scripts/install-updater.sh`.
10. **Check it:** `bash scripts/doctor.sh` should show no ✗.

## Integrations (after the base install works)
- Website leads: `/form`, `/crm-track.js` or the API (Settings → Website tracking).
- WhatsApp Cloud API: webhook `https://<domain>/api/whatsapp/webhook`.
- Meta Lead Ads: webhook `https://<domain>/api/meta/leads/webhook`; set the Page ID and token under Settings → Meta. Map form questions to CRM fields under Settings → Meta → field mapping. "Fetch missed leads" takes a From date and keeps each lead's real created date.
- Email, push, Google Calendar, Meta CAPI, Google Ads: Settings → Integrations. Push keys are generated automatically per install; each person enables notifications on their own device.

## Updates, backups, rollback
- Update: `bash scripts/update.sh` (or the **Update now** button). It backs up the database first, switches to the newest release, rebuilds and health-checks.
- Roll back: `bash scripts/update.sh vX.Y.Z` with the previous version.
- The database lives in the Docker volume `<folder>_crm-data`, so rebuilds never touch it. Nightly backups are in `/data/backups/`; copy them off the server too. See `docs/OPERATIONS.md`.
- Release process (maintainer): bump `package.json`, push to `main`, publish a GitHub release tagged `vX.Y.Z`.

## Before handing over
- Valid HTTPS certificate and their brand on the login page.
- Admin can log in; a test lead through `/form` appears within seconds and notifies; a file upload to a lead works.
- Settings → Data & logs shows a backup. Phone install and notifications work.
- Delete the test lead. Write down where everything lives (folder, `.env`, proxy config, backup copy).

## Known limits
- SQLite means one server, no clustering; fine for a small team.
- No licence or billing system yet; each install is manual.
- Meta DMs and comments inbox, IndiaMART/JustDial import, Razorpay links and click-to-call are not built yet.
