# Public demo

A showcase install with a sample business (Suryodaya Solar Solutions, Pune) across every app, a shared demo login,
risky actions switched off, and a reset to fresh sample data every night at 3 am IST.

Turned on by `DEMO_MODE=1` (see `lib/demo.ts`). Never set it on a client install.

## What demo mode does

- **Sample data**: on start, an empty database gets leads across the pipeline, notes, tasks, WhatsApp chats, quotes,
  invoices and payments, projects with tasks and time, inventory in two locations, staff with attendance and leave,
  and expenses in the books. Dates are relative to today, so it never looks stale.
- **Demo login**: shown on the login page with a "Fill in the demo login" button (`DEMO_USER_EMAIL` / `DEMO_USER_PASSWORD`).
  The demo user is an admin so visitors can see every screen.
- **Switched off** (proxy.ts): passwords, 2FA, team and user changes, core settings and branding, integrations and
  connections, API tokens, licence and system actions, backups, lead export, and anything that sends email or WhatsApp.
- **Banner**: "Live demo · Get this for your business" linking to `DEMO_CTA_URL`.
- **Licence**: `DEMO_LICENCE_KEY` is written on every start, so a reset never loses it. Issue it from
  erp.marketingwithdbs.com for the demo's domain with every app.

## Set up

Works on a fresh server (e.g. Oracle Cloud Always Free) or on a VPS that already hosts sites and client installs:
the script runs the demo as its own Docker project (`dbs-demo`) on a free local port, adds one Nginx site for the
demo domain, and never removes or changes existing sites, the server clock or other containers. It needs about 2 GB
of free memory while building.

1. Point a DNS `A` record for the demo domain at the server's IP. (On Oracle Cloud, also allow TCP 80 and 443 in the
   subnet's security list.)
2. On the server, give this folder its own read-only key for the private repo and clone it:
   ```bash
   ssh-keygen -t ed25519 -N "" -f ~/.ssh/deploy_dbs-demo -q && cat ~/.ssh/deploy_dbs-demo.pub
   ```
   Add the printed key at GitHub → this repo → Settings → Deploy keys (read-only), then:
   ```bash
   ssh-keyscan github.com >> ~/.ssh/known_hosts
   sudo mkdir -p /opt/dbs-demo && sudo chown "$USER" /opt/dbs-demo
   GIT_SSH_COMMAND="ssh -i ~/.ssh/deploy_dbs-demo -o IdentitiesOnly=yes" git clone git@github.com:sonuprsd291/dbs-easy-suite.git /opt/dbs-demo
   git -C /opt/dbs-demo config core.sshCommand "ssh -i $HOME/.ssh/deploy_dbs-demo -o IdentitiesOnly=yes"
   ```
3. Run the setup (Docker if missing, build, Nginx site, HTTPS, nightly reset):
   ```bash
   sudo bash /opt/dbs-demo/deploy/demo/setup.sh
   ```
   If the server's web server isn't Nginx (Apache, Caddy, Traefik, a hosting panel), the script leaves it alone and
   prints the local port to reverse-proxy the demo domain to.
4. Put the licence in `/opt/dbs-demo/.env` as `DEMO_LICENCE_KEY=…`, then `cd /opt/dbs-demo && sudo docker compose -p dbs-demo up -d`.

## Day to day

| Task | Command (from `/opt/dbs-demo`) |
|---|---|
| Reset now | `sudo bash deploy/demo/reset.sh` |
| Update to the latest code | `sudo bash deploy/demo/update.sh` |
| Logs | `sudo docker compose -p dbs-demo logs -f --tail 100` |
| Reset log | `tail /var/log/dbs-demo-reset.log` |
