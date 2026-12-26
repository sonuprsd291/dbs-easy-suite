# Running the CRM

Everything lives in one folder (`/data` in Docker): the SQLite database, uploaded files, WhatsApp media, the session secret and `backups/`.

## Updating

Client installs follow **releases** (tags like `v1.2.3`), never raw `main`.

```bash
cd /opt/dbs-suite
bash scripts/doctor.sh      # optional: checks config, GitHub access, disk, backups
bash scripts/update.sh      # newest release: backs up the database, switches version, rebuilds, health-checks
```

`bash scripts/update.sh v1.2.3` installs a specific release (this is also how you roll back). Don't run plain `git pull` on a release install: it sits on a tag, not a branch.

If it says it can't reach GitHub, the repo is private and the server has no key yet: run `bash scripts/setup-deploy-key.sh` once, add the printed key as a read-only **Deploy key** in the repo's settings, and run it again. (Git only tries default key names, so the script also points this folder at the key.)

Image install (GHCR): set the version in `deploy/docker-compose.yml`, then `docker compose pull && docker compose up -d`.

Database changes apply automatically on start and only ever add tables or columns.

**One-click updates:** run `sudo bash scripts/install-updater.sh` once. A cron job checks GitHub every minute; Settings → General then shows what's new in the newest release and an **Update now** button, which runs `scripts/update.sh` (with a backup first). The container never gets access to Docker. Progress and errors: `updates/update.log`. To follow `main` instead of releases (your own instance only), add `CRM_UPDATE_CHANNEL=main` to `.env`.

**Before every update** `update.sh` backs up the database itself into `/data/backups/` (visible in Settings → Data & logs).

## Rolling back

```bash
bash scripts/update.sh v1.2.2     # the version you were on (update.sh printed it)
```
Only if the new version changed data in a way you want to undo, restore the backup taken just before the update (see Restoring).

## Backups

* Automatic: a consistent copy of the database every night at `/data/backups/crm-YYYYMMDD-HHMM.db`; the newest 14 are kept (`BACKUP_KEEP_DAYS` changes this).
* Manual: Settings → Data & logs → *Back up now* / *Download*.
* **Copy them off the server.** A backup on the same disk doesn't survive losing the server. Example nightly copy to any cloud with [rclone](https://rclone.org):

  ```bash
  # crontab -e   (runs at 03:30)
  30 3 * * * rclone copy /var/lib/docker/volumes/dbs-suite_crm-data/_data/backups remote:crm-backups --max-age 2d
  ```
  Find the real path with `docker volume inspect`. Uploaded files (`/data/uploads`) and WhatsApp media (`/data/wa-media`) are not inside the database copies — copy those folders too if the files matter.

## Restoring

```bash
cd /opt/dbs-suite
docker compose down
# replace the database with the backup (the data volume is `<folder>_crm-data`: find it with `docker volume ls`, path with `docker volume inspect`)
cp /path/to/crm-20260101-0300.db <data-volume>/crm.db   # DB_PATH is /data/crm.db
rm -f <data-volume>/crm.db-wal <data-volume>/crm.db-shm
docker compose up -d
```

## Locked out of two-step sign-in

The Owner can use Team → *Reset 2-step* next to your name (admins can do it for other team members). If you are the Owner:

```bash
docker compose exec crm node -e "const D=require('better-sqlite3');const d=new D(process.env.DB_PATH);d.prepare(\"UPDATE User SET totpEnabled=0,totpSecret=NULL WHERE email=?\").run('you@example.com')"
```

## Reset a forgotten admin password

The Owner: Team → *Reset password* (admins can reset other team members, not other admins). Otherwise set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env` on a fresh database only — for an existing database use the two-step reset command above with `UPDATE User SET passwordHash=...` (generate a hash via the app's Team page on a second admin), or restore a backup.

## Checks after an update

* `bash scripts/doctor.sh` shows no ✗.
* `https://your-crm/login` loads and you can sign in.
* Settings → Data & logs shows a recent backup.
* Send yourself a test lead from the website form; it appears on the board and in notifications.
