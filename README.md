# SMB CRM

A self-hosted, white-label CRM for small businesses. Built with Next.js, SQLite, and WhatsApp Cloud API.

![Pipeline](https://img.shields.io/badge/Next.js-16.4-black) ![SQLite](https://img.shields.io/badge/Database-SQLite-blue) ![Docker](https://img.shields.io/badge/Deploy-Docker-2496ED)

## Features

- **Pipeline board** — Kanban-style lead management with drag-and-drop
- **WhatsApp inbox** — Send and receive messages via WhatsApp Cloud API
- **Lead capture form** — Embeddable form at `/form` for your website
- **Meta Conversions API** — Server-side lead events to your Meta Pixel
- **Google Enhanced Conversions** — Upload conversions to Google Ads via gclid
- **Web Push / PWA** — Browser notifications when a new lead comes in
- **White-label branding** — Set your business name, color, and logo from the Settings UI
- **Self-contained** — SQLite database, no external services required

---

## Quick Start (Docker)

### 1. Clone the repo

```bash
git clone https://github.com/sonuprsd291/smb-crm.git
cd smb-crm
```

### 2. Create your env file

```bash
cp .env.local.example .env.local
```

The only required change for a basic setup:

```env
DB_PATH=/data/crm.db
```

Everything else (WhatsApp keys, Meta Pixel, Google Ads) can be configured from the **Settings** page inside the app.

### 3. Start

```bash
docker compose up -d
```

App runs on **http://localhost:3000**

---

## Deploy on a VPS (DigitalOcean / Hostinger / AWS)

### Prerequisites
- A Linux VPS with Docker and Docker Compose installed
- A domain pointed to your server

### Steps

```bash
# 1. SSH into your server
ssh user@your-server-ip

# 2. Clone the repo
git clone https://github.com/sonuprsd291/smb-crm.git
cd smb-crm

# 3. Set up env
cp .env.local.example .env.local
nano .env.local   # set DB_PATH=/data/crm.db

# 4. Start
docker compose up -d

# 5. Check it's running
docker compose logs -f
```

### Nginx reverse proxy (HTTPS)

```nginx
server {
    listen 80;
    server_name crm.yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

Then get a free SSL certificate:
```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d crm.yourdomain.com
```

---

## Local Development

```bash
# Install dependencies
npm install

# Run the seed (creates DB tables and sample data)
node prisma/seed.mjs

# Start dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

---

## Configuration

All integrations are configured from the **Settings** page (`/settings`) inside the app. No file editing required after first deploy.

| Section | What it configures |
|---|---|
| Branding | Business name, brand color, logo URL, support email |
| WhatsApp | Phone Number ID, Access Token, Verify Token |
| Meta Conversions API | Pixel ID, Access Token, Test Event Code |
| Google Enhanced Conversions | Developer Token, Customer ID, Conversion Action, OAuth credentials |
| Web Push / PWA | VAPID keys for browser push notifications |

Values saved in Settings override environment variables.

### WhatsApp Webhook

After setting your WhatsApp credentials, configure the webhook in Meta Developer Console:

- **URL:** `https://crm.yourdomain.com/api/wa/webhook`
- **Verify Token:** the value you set in Settings → WhatsApp → Verify Token

### Lead Capture Form

Embed on any website:

```html
<iframe
  src="https://crm.yourdomain.com/form"
  width="100%"
  height="600"
  frameborder="0"
></iframe>
```

---

## Environment Variables

See [`.env.local.example`](.env.local.example) for the full list. All variables can also be set from the Settings UI.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack)
- **Database:** SQLite via `better-sqlite3`
- **Styling:** Tailwind CSS + shadcn/ui
- **Fonts:** Plus Jakarta Sans + Nunito Sans
- **Drag & drop:** @dnd-kit
- **Push notifications:** web-push (VAPID)
- **Deployment:** Docker + standalone output

---

## Updating

```bash
git pull
docker compose up -d --build
```

Data is stored in the `/data` Docker volume and is preserved across updates.
