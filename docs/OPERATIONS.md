# Running the CRM

Everything lives in one folder (`/data` in Docker): the SQLite database, uploaded files, WhatsApp media, the session secret and `backups/`.

## Updating

Git install (`/opt/smb-crm`):

```bash
cd /opt/smb-crm && git pull && docker compose up -d --build
```

Image install (GHCR): set the version in `deploy/docker-compose.yml`, then

```bash
docker compose pull && docker compose up -d
```

Database changes apply automatically on start and only ever add tables or columns.

**One-click updates (installs built from git):** run `sudo bash scripts/install-updater.sh` once on the server. It adds a small cron job that checks GitHub every minute. Settings → General then shows what's new and an **Update now** button, which takes a backup and runs `git pull` + `docker compose up -d --build` on the host. The CRM container never gets access to Docker. Progress and errors: `updates/update.log` in the CRM folder. The cron user needs git access to the repo (the same one you use to `git pull`).

**Before every update:** Settings → Data & logs → *Back up now* (or copy `/data/backups/` — one is made nightly).

## Rolling back

1. Put the previous version back (`git checkout <tag-or-commit>` then `docker compose up -d --build`, or the previous image tag).
2. Only if the new version changed data in a way you want to undo: restore the backup taken before the update (below).

## Backups

* Automatic: a consistent copy of the database every night at `/data/backups/crm-YYYYMMDD-HHMM.db`; the newest 14 are kept (`BACKUP_KEEP_DAYS` changes this).
* Manual: Settings → Data & logs → *Back up now* / *Download*.
* **Copy them off the server.** A backup on the same disk doesn't survive losing the server. Example nightly copy to any cloud with [rclone](https://rclone.org):

  ```bash
  # crontab -e   (runs at 03:30)
  30 3 * * * rclone copy /var/lib/docker/volumes/smb-crm_data/_data/backups remote:crm-backups --max-age 2d
  ```
  Find the real path with `docker volume inspect`. Uploaded files (`/data/uploads`) and WhatsApp media (`/data/wa-media`) are not inside the database copies — copy those folders too if the files matter.

## Restoring

```bash
cd /opt/smb-crm
docker compose down
# replace the database with the backup (volume path as above)
cp /path/to/crm-20260101-0300.db <data-volume>/dev.db   # use your DB_PATH file name
rm -f <data-volume>/dev.db-wal <data-volume>/dev.db-shm
docker compose up -d
```

## Locked out of two-step sign-in

Another admin can use Team → *Reset 2-step* next to your name. If you are the only admin:

```bash
docker compose exec crm node -e "const D=require('better-sqlite3');const d=new D(process.env.DB_PATH);d.prepare(\"UPDATE User SET totpEnabled=0,totpSecret=NULL WHERE email=?\").run('you@example.com')"
```

## Reset a forgotten admin password

Another admin: Team → *Reset password*. Otherwise set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env` on a fresh database only — for an existing database use the two-step reset command above with `UPDATE User SET passwordHash=...` (generate a hash via the app's Team page on a second admin), or restore a backup.

## Checks after an update

* `https://your-crm/login` loads and you can sign in.
* Settings → Data & logs shows a recent backup.
* Send yourself a test lead from the website form; it appears on the board and in notifications.
