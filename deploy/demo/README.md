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

## Set up on a new server (Oracle Cloud Always Free)

1. Create an Ubuntu 22.04 VM (shape VM.Standard.A1.Flex, 2 OCPU / 12 GB). In its subnet's security list, add ingress
   rules for TCP 80 and 443 from 0.0.0.0/0.
2. Point a DNS `A` record for the demo domain at the VM's public IP.
3. On the VM, give it read access to this private repo and clone it:
   ```bash
   ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 -q && cat ~/.ssh/id_ed25519.pub
   ```
   Add the printed key at GitHub → this repo → Settings → Deploy keys (read-only), then:
   ```bash
   ssh-keyscan github.com >> ~/.ssh/known_hosts
   git clone git@github.com:sonuprsd291/dbs-easy-suite.git ~/dbs-demo
   ```
4. Run the setup (Docker, firewall, build, Nginx, HTTPS, nightly reset):
   ```bash
   sudo bash ~/dbs-demo/deploy/demo/setup.sh
   ```
5. Put the licence in `~/dbs-demo/.env` as `DEMO_LICENCE_KEY=…`, then `cd ~/dbs-demo && sudo docker compose -p dbs-demo up -d`.

## Day to day

| Task | Command (from `~/dbs-demo`) |
|---|---|
| Reset now | `sudo bash deploy/demo/reset.sh` |
| Update to the latest code | `sudo bash deploy/demo/update.sh` |
| Logs | `sudo docker compose -p dbs-demo logs -f --tail 100` |
| Reset log | `tail /var/log/dbs-demo-reset.log` |
