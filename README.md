<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/suite-logo-dark.svg">
    <img src="public/brand/suite-logo.svg" alt="DBS Easy Business Suite" height="84">
  </picture>
</p>

<p align="center"><b>Self-hosted business suite for growing businesses</b><br>CRM · Invoice · Projects · Accounts · Inventory · HR · Email · Calendar</p>

<p align="center"><img src="public/brand/app-icons.png" alt="The eight apps: CRM, Invoice, Projects, Accounts, Inventory, HR, Email, Calendar" width="560"></p>

---

A self-hosted, white-label business suite for small businesses: **CRM** and **GST invoicing** in one app. Built with Next.js, SQLite, and WhatsApp Cloud API.

Modules (switch each on or off in Settings): **DBS EasyCRM**, **DBS Easy Invoice**. Inventory is planned.

![Pipeline](https://img.shields.io/badge/Next.js-16.4-black) ![SQLite](https://img.shields.io/badge/Database-SQLite-blue) ![Docker](https://img.shields.io/badge/Deploy-Docker-2496ED)

## Features

### Invoicing (DBS Easy Invoice)

- **GST quotes and tax invoices**: CGST/SGST or IGST by place of supply, HSN/SAC codes, round-off and amount in words
- **PDF with UPI QR**: A4 documents with your bank details and a scan-to-pay code
- **Customer link**: share a page where the customer views the invoice, downloads the PDF, and accepts or declines a quote
- **Send and collect**: email the PDF, WhatsApp the link, record part and full payments, convert a quote to an invoice
- **From any lead**: Quote and Invoice buttons on the lead page pre-fill the customer
- **Numbering**: `INV/2026-27/0001`, restarting every April. Set business, GSTIN and bank details in Settings → Invoicing

### CRM (DBS EasyCRM)

- **Pipeline board** — Kanban-style lead management with drag-and-drop
- **WhatsApp inbox** — Send and receive text, photos, videos, voice notes and documents via WhatsApp Cloud API. Every new number becomes a lead automatically (click-to-WhatsApp ad data is captured), and the full chat appears in a WhatsApp tab on the lead
- **Mobile / PWA** — Installable on phones (Android: Install app; iPhone: Share → Add to Home Screen; needs HTTPS). Phones get a bottom tab bar and full-screen chat/lead views.
- **Website lead tracking** — Script + API capture leads from Gravity Forms, Elementor, CF7 or custom sites with UTM, ad group, ad, gclid/gbraid/wbraid, fbclid, fbc, fbp, landing page and visitor details
- **Lead capture form** — Embeddable form at `/form` for your website
- **Ad conversion tracking** — Sends Lead → Qualified → Converted (with deal value) to Meta Conversions API and Google Ads, so ads optimise for leads that close
- **Web Push / PWA** — Browser notifications when a new lead comes in
- **White-label branding** — Set your business name, color, and logo from the Settings UI
- **Login + roles** — Password-protected, with Admin and User roles and a Team page to manage access
- **Self-contained** — SQLite database, no external services required

---

## Quick Start (Docker)

### 1. Clone the repo

```bash
git clone https://github.com/sonuprsd291/dbs-easy-suite.git
cd dbs-easy-suite
```

### 2. Create your env file

```bash
cp .env.local.example .env.local
```

Nothing is required for a basic setup. Optionally set the first admin so it's created on first start:

```env
ADMIN_EMAIL=owner@clientbusiness.com
ADMIN_PASSWORD=a-strong-password
```

If you leave these blank, opening the CRM for the first time shows a **Create admin account** screen. Do this right after deploying: until an admin exists, anyone who opens the URL can claim it.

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
git clone https://github.com/sonuprsd291/dbs-easy-suite.git
cd dbs-easy-suite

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

# Optional: load 5 demo leads
node prisma/seed.mjs

# Start dev server (tables are created automatically)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

---

## Custom Pipeline Stages

Admins can shape the pipeline to the business: use a column's **⋯ → Edit stage** to rename, recolor or change its type, **Move left/right** to reorder, and **+ Add stage** at the end of the board to create one. Deleting a stage moves its leads to a stage you pick.

Each stage has a type that drives ad conversions, so renaming never breaks tracking:

| Type | Sends |
|---|---|
| In progress | nothing |
| Qualified | Qualified event |
| Won / Converted | Qualified + Converted (with deal value) |
| Lost | nothing; excluded from pipeline value |

New leads from forms and the API land in the first stage.

Custom fields (Settings → Custom fields) appear automatically in the **Add Lead** popup, the lead details editor, the hosted `/form` page, and the WordPress plugin mapping (after Sync).

## Lead Page: comments, files & tasks

Clicking a lead opens its own page (`/leads/<id>`) with contact details, custom fields, ad tracking, and three tabs:

- **Activity** — team comments plus automatic stage-change history.
- **Tasks** — to-dos with due date and assignee. Everyone's open tasks are on the **Tasks** page (overdue → today → upcoming).
- **Files** — drag-and-drop attachments up to 15 MB each. Files are stored next to the database (`/data/uploads` in Docker, so the `crm-data` volume backs them up too). Only images and PDFs preview in the browser; everything else downloads.

Behind Nginx, allow uploads: `client_max_body_size 20m;`

## Users & Roles

The CRM is password-protected. Every page and API requires sign-in, except the public lead form (`/form`, `/api/form`) and the WhatsApp webhook.

| | Admin | User |
|---|:---:|:---:|
| Pipeline: view, add, edit, move leads | ✓ | ✓ |
| WhatsApp inbox: read and reply | ✓ | ✓ |
| Delete leads | ✓ | |
| Settings (branding, integrations) | ✓ | |
| Team: add users, change roles, reset passwords, deactivate | ✓ | |

- Admins add team members on the **Team** page and share the temporary password. Users change it from the account menu (bottom-left).
- Deactivating a user, changing their role, or resetting their password signs them out everywhere immediately.
- The last active admin can't be demoted, deactivated, or deleted.
- After 5 failed sign-ins, that email is locked for 15 minutes from that IP.
- Sessions last 7 days. Passwords are hashed with scrypt.

**Locked out of the admin account?** On the server:

```bash
docker compose exec crm node scripts/reset-password.mjs admin@example.com 'NewPassword123' --admin
```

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

> **Generate new VAPID keys for every customer** (`npx web-push generate-vapid-keys`). Never reuse one pair across installs.

Values saved in Settings override environment variables.

### Ad conversion tracking (Meta + Google)

The CRM reports three funnel events back to your ad platforms, each **once per lead**:

| CRM action | Event | Meta event (default) | Google conversion action |
|---|---|---|---|
| Lead created | Lead | `Lead` | Lead — Conversion Action ID |
| Moved to Qualified, Proposal or Won | Qualified | `QualifiedLead` | Qualified — Conversion Action ID |
| Moved to Won | Converted (+ deal value) | `Purchase` | Converted — Conversion Action ID |

Moving a lead straight to Won sends Qualified first, then Converted. Moving it back and forward again doesn't resend.

**Matching:** Meta uses hashed email, phone and `fbclid`. Google uses `gclid`, or hashed email/phone if *enhanced conversions for leads* is turned on in Google Ads. 10-digit phone numbers are assumed to be Indian (+91); set `DEFAULT_COUNTRY_CODE` to change that.

**Setup**

1. **Meta:** Settings → Meta: add Pixel ID and a System User access token. Optional: rename the Qualified / Converted events.
2. **Google:** in Google Ads → Goals → Conversions, create up to three conversions of type **Import → CRMs, files or other data sources → Track conversions from clicks**. Paste each one's ID into Settings → Google. Set *Converted* as the **Primary** action used for bidding and the others as Secondary. Leave any you don't want blank.
3. **Test:** Settings → Ad conversion tracking → **Test** buttons. Meta only receives it if a Test Event Code is set (it then shows in Events Manager → Test Events). Google validates the request without recording anything.
4. **Monitor:** the **Recent events** table on the same page shows every event sent, skipped or failed and why.

Google only accepts click conversions up to 90 days after the click, and Meta only accepts events dated within 7 days of when they're sent, so keep the pipeline moving.

### WhatsApp Webhook

After setting your WhatsApp credentials, configure the webhook in Meta Developer Console:

- **URL:** `https://crm.yourdomain.com/api/whatsapp/webhook`
- **Verify Token:** the value you set in Settings → WhatsApp → Verify Token
- Also set **App Secret** (Meta App → Settings → Basic) in Settings → WhatsApp. The CRM then rejects webhook calls that aren't signed by Meta.

### Custom lead fields

Admins add their own lead fields in **Settings → Custom lead fields**: text, long text, number, link, dropdown or date. They show on every lead under **Details**, any team member can edit them, and they can be renamed or reordered without breaking anything (each field keeps a fixed key).

Website submissions fill them automatically when a form field has the same name or key (e.g. a form field "Website or Instagram Link" fills the custom field of that name). In the Gravity Forms plugin, each custom field also appears under **CRM custom fields** in the feed so you can map it explicitly. API senders can pass `"custom": { "<key>": "value" }`.

### Website lead tracking (Gravity Forms, any site, custom code)

Full setup with copy-paste code is in **Settings → Website lead tracking**. In short:

1. **Add the script to every page** of the website: `<script src="https://crm.yourdomain.com/crm-track.js" async></script>`
   It stores UTM parameters and click IDs as first-touch and last-touch cookies for 90 days, sets Meta `_fbc` / `_fbp`, and fills hidden form fields automatically.
2. **Send leads to the CRM**, one of:
   - **Gravity Forms:** install the **CRM Lead Sync for Gravity Forms** plugin (download from Settings → Website lead tracking). Enter the CRM URL and API key under Forms → Settings → CRM Lead Sync, then add a feed on each form to map fields: name / first / last, email, phone, company, message, deal value, city, state, PIN, country, custom fields, and optional tracking overrides. Includes conditional logic, entry notes, a tracking box on each entry with a **Send to CRM again** button, and loads the tracking script for you. Source: `integrations/wordpress/crm-lead-sync/`. Installable zip: `integrations/wordpress/crm-lead-sync.zip`.
   - **Any form, no code:** use `crm-track.js` with `data-capture="all"`. Every form submission is also posted to the CRM.
   - **Custom site / backend / Zapier:** `POST /api/leads/inbound` with header `X-CRM-Key`, or `CRMTrack.submit({...})` in the browser.

Captured per lead: `utm_source/medium/campaign/term/content/id`, `utm_adgroup` (or adset), `utm_ad`, ad group / ad IDs, placement, network, device, match type, `gclid`, `gbraid`, `wbraid`, `fbclid`, `fbc`, `fbp`, `ttclid`, `msclkid`, landing page, referrer, IP, user agent, Pixel event ID, form name, first-touch data, first/last name, city, state, PIN/ZIP, country, plus any other form fields. Everything shows under **Tracking** on the lead.

All of it is used for ad matching: Meta gets hashed email, phone, name, city, state, ZIP and country, plus `fbc`, `fbp`, IP and user agent. Google gets `gclid` / `gbraid` / `wbraid` and hashed email, phone and address.

**Meta Pixel dedupe:** if the site also fires a browser `Lead` event, pass `eventID: CRMTrack.eventId()` so Meta counts the browser and server events once.

**Tip — add these to your ad URLs** so ad group and ad names come through:
- Meta (URL parameters): `utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_adgroup={{adset.name}}&utm_ad={{ad.name}}&utm_id={{campaign.id}}&placement={{placement}}`
- Google (tracking template / final URL suffix): `utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_adgroup={adgroupid}&utm_ad={creative}&utm_term={keyword}&matchtype={matchtype}&network={network}&device={device}` (gclid is added automatically)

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

### Customers (ready-made image, no git)

Install with `deploy/docker-compose.yml` and `deploy/.env.example` (copy them to the server, rename `.env.example` to `.env`, then `docker compose up -d`). To update:

```bash
docker compose pull && docker compose up -d
```

Admins also see an **Update available** notice in the app (and the current version under Settings → General). For hands-off updates, run the same two commands from a nightly cron job. Pin a version with `CRM_TAG=1.2.0` in `.env` if you'd rather update on purpose.

### Publishing a new version (you)

1. Bump `"version"` in `package.json` (e.g. `1.1.0`) and commit.
2. `git tag v1.1.0 && git push origin main --tags`

GitHub Actions builds the image and publishes it as `ghcr.io/<owner>/dbs-easy-suite:1.1.0` and `:latest`, and creates a GitHub release with notes. **One-time:** after the first run, open the repo's Packages → `dbs-easy-suite` → Package settings → change visibility to **Public** so customers can pull it without a login (the source code stays private). Business name, colour and logo are set inside the app, so one image serves every customer.

### From source

```bash
git pull
docker compose up -d --build
```

Data is stored in the `/data` Docker volume and is preserved across updates. Database tables are migrated automatically on start.

### Back up a customer's data

```bash
docker compose exec crm node -e "require('better-sqlite3')('/data/crm.db').backup('/data/backup.db')"
docker compose cp crm:/data/backup.db ./crm-backup-$(date +%F).db
```
