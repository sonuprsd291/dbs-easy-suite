<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/suite-logo-dark.svg">
    <img src="public/brand/suite-logo.svg" alt="DBS Easy Business Suite" height="84">
  </picture>
</p>

<p align="center"><b>Self-hosted business suite for growing businesses</b><br>CRM · Invoice · Projects · Accounts · Inventory · HR · Email · Calendar</p>

<p align="center"><img src="public/brand/app-icons.png" alt="The nine apps: CRM, Invoice, Projects, Accounts, Inventory, HR, Email, Calendar, WhatsApp" width="560"></p>

---

**DBS Easy Business Suite** runs your whole business in one self-hosted app: leads and WhatsApp, GST billing, projects, books, stock, staff, email and meetings. One install, one login and one customer list, with each app switched on only when you need it. Built for Indian businesses (GST, TDS, PF/ESI, UPI, ₹) and white-labelled with your own name, colour and logo.

![Next.js](https://img.shields.io/badge/Next.js-16-black) ![SQLite](https://img.shields.io/badge/Database-SQLite-blue) ![Docker](https://img.shields.io/badge/Deploy-Docker-2496ED) ![PWA](https://img.shields.io/badge/Mobile-PWA-5A0FC8)

## Contents

- [The apps](#the-apps)
- [Core: included with every install](#core-included-with-every-install)
- [Industry packs](#industry-packs)
- [AI and MCP](#ai-and-mcp)
- [Install](#install)
- [Users and roles](#users-and-roles)
- [CRM in detail](#crm-in-detail)
- [Updating, backups and rollback](#updating-backups-and-rollback)
- [Development](#development)
- [More documentation](#more-documentation)

---

## The apps

Switch each app on or off in **Core settings → Workspace → Products**. Home shows everyone the apps they can use. On a computer each app opens in its own tab, or in its own window once installed (the install button on its tile on Home); on a phone, install from **More → Install apps**.

| | App | What it does |
|---|---|---|
| <img src="public/pwa/crm-192.png" width="40"> | **DBS EasyCRM** | Leads, pipeline, WhatsApp inbox, tasks and automations |
| <img src="public/pwa/invoice-192.png" width="40"> | **DBS Easy Invoice** | GST quotes, invoices, recurring billing and payments |
| <img src="public/pwa/projects-192.png" width="40"> | **DBS Easy Projects** | Clients, projects, tasks, time and retainers |
| <img src="public/pwa/accounts-192.png" width="40"> | **DBS Easy Accounts** | Double-entry books, expenses, banking, GST and TDS |
| <img src="public/pwa/inventory-192.png" width="40"> | **DBS Easy Inventory** | Items, stock in every location, purchases and production |
| <img src="public/pwa/hr-192.png" width="40"> | **DBS Easy HR** | Staff, selfie attendance, leave and payroll with PF, ESI and payslips |
| <img src="public/pwa/email-192.png" width="40"> | **DBS Easy Email** | Team inbox, email campaigns and automated follow-up sequences |
| <img src="public/pwa/calendar-192.png" width="40"> | **DBS Easy Calendar** | Team calendar, customer meetings and public booking pages |

### DBS EasyCRM
- **Pipeline board** with drag and drop, custom stages, deal values, owners, tags and custom fields
- **WhatsApp inbox** (Cloud API): text, photos, videos, voice notes and documents; every new number becomes a lead, with click-to-WhatsApp ad data; templates, auto-replies, office-hours replies and broadcasts
- **Social inbox** for Instagram and Facebook messages
- **Lead capture** from Meta Lead Ads, website forms, the hosted `/form` page, the [DBS Easy Form](integrations/wordpress/dbs-easy-form) WordPress plugin, the form plugins you already use (Contact Form 7, WPForms, Elementor Pro, Gravity Forms and others) and the API, with full UTM and click-ID tracking
- **Today, Tasks and follow-ups**: overdue and due-today work, reminders and repeating tasks
- **Automations**: assign, tag, move, notify and message based on rules; round-robin lead assignment and branches
- **Dashboard and team performance**, goals, rewards and leaderboards
- **Lead analysis**: AI summary per lead, weekly insights, follow-up discipline check, live Google Sheets feed and CSV export
- **Ad conversion tracking** back to Meta Conversions API and Google Ads (Lead → Qualified → Converted, with value)

### DBS Easy Invoice
- GST quotes and tax invoices: CGST/SGST or IGST by place of supply, HSN/SAC codes, round-off and amount in words
- A4 PDF with your bank details and a UPI scan-to-pay QR code
- A customer link to view, download, and accept or decline a quote
- Email the PDF, WhatsApp the link, record part and full payments, convert a quote to an invoice
- Recurring invoices, saved items, reports and billing automations
- Numbering such as `INV/2026-27/0001` that restarts every April

### DBS Easy Projects
- Clients, projects and task boards with assignees and due dates
- Time logging, retainers and project reports with a printable version

### DBS Easy Accounts
- Double-entry books with a chart of accounts, journals and ledgers
- Expenses, bills, vendors, payments made and received
- Bank accounts and reconciliation
- GST and TDS summaries, financial reports and period locking

### DBS Easy Inventory
- Items with units, HSN codes, serial numbers and stock in every location
- Purchases, suppliers, stock movements, transfers and low-stock alerts
- Production (bill of materials) and a full stock history

### DBS Easy HR
- Staff profiles, salary structures and statutory details
- Attendance with selfie punch-in, a daily register and leave requests
- Payroll with PF, ESI and printable payslips; each person sees their own under **My HR**

### DBS Easy Email
- Shared team inbox for your business mailboxes
- Contact lists, templates and email campaigns, with unsubscribe handling
- Automated follow-up sequences

### DBS Easy Calendar
- Month, week, day and list views, repeating meetings and reminders
- Team free/busy, with dates from CRM, Projects, HR and Invoice shown alongside
- Public booking pages that create a lead with its campaign source, remind customers by email and let them reschedule or cancel, ask your own questions, and embed in any website
- A bookings list with attended and no-show, and an `.ics` feed for other calendars

---

## Core: included with every install

- **Sign-in**: email and password, Google sign-in, two-step verification (authenticator app), lock-out after repeated failures
- **Team and roles**: owner, admins and members, with a separate role in each app (see [Users and roles](#users-and-roles))
- **Contacts and companies** shared by every app, with GST number lookup
- **Team Chat** for internal messages
- **Notifications** in the app and as push notifications on phones and desktops, with each app's own icon
- **Branding**: your business name, colour and logo on screens, documents and installed apps
- **Settings hub**: one place for company profile, integrations, data import and export, backups and the activity log
- **Mobile**: installable on Android and iPhone, with a bottom tab bar and full-screen views
- **Updates** from inside the app: **Core settings → Update now**

---

## Industry packs

A pack adds features for one kind of business to an app. Packs are off by default and show nothing until an admin switches them on.

| Pack | Adds to | For |
|---|---|---|
| **Repair Service** | CRM | Repair and service centres: devices booked in on a lead, job statuses, technicians who see only their jobs, parts and services, printable job sheets, invoice from a job |
| **Private Label Plant** | Inventory | Private-label and contract packing plants (water, beverages, oil, cosmetics, food): client orders, goods inward, production with wastage and QC, dispatch, live stock and a client portal |

---

## AI and MCP

**AI in the apps.** Add an AI provider in **Settings → AI**: Google Gemini, OpenRouter, Groq, a local model through Ollama, Anthropic Claude, OpenAI or any OpenAI-compatible service. The apps then offer AI help where it is useful, such as reading bills and documents, drafting replies and analysing leads.

**MCP for AI assistants.** The suite has an MCP server at `/api/mcp`. Connect Claude or another MCP-capable assistant with a personal access token (**Account → AI assistants**) and it can look up and work with your leads, invoices, projects, accounts, stock, staff, email and calendar, as you and with your permissions. Anything that would reach a customer is created as a draft; nothing is sent.

---

## Install

You need a Linux server with Docker and Docker Compose (1 vCPU and 1 GB RAM minimum, 2 GB comfortable) and a domain pointed at it. HTTPS is required for phone install and push notifications.

### On a server

```bash
git clone https://github.com/sonuprsd291/dbs-easy-suite.git /opt/dbs-suite
cd /opt/dbs-suite
bash scripts/update.sh            # switches to the newest release
cp .env.local.example .env        # then set APP_URL and, optionally, the first admin
docker compose up -d --build
```

The app listens on `127.0.0.1:3000`. Put Nginx in front of it:

```nginx
server {
    listen 80;
    server_name suite.yourdomain.com;
    client_max_body_size 20m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

```bash
sudo certbot --nginx -d suite.yourdomain.com
```

Then:

1. **Open the site straight away and create the admin.** Until an admin exists, anyone who opens the URL can claim it.
2. **Turn on one-click updates:** `sudo bash scripts/install-updater.sh`.
3. **Check the install:** `bash scripts/doctor.sh` should show no ✗.

Business name, colour, logo and every integration (WhatsApp, Meta, Google, email, AI) are set from **Settings** inside the app. Step-by-step setup for a client server: [docs/CLIENT-SETUP.md](docs/CLIENT-SETUP.md).

### Ready-made image (no build)

Copy `deploy/docker-compose.yml` and `deploy/.env.example` to the server, rename `.env.example` to `.env`, then:

```bash
docker compose up -d
```

### Environment variables

See [`.env.local.example`](.env.local.example) for the full list. Values saved in Settings override them.

---

## Users and roles

Everyone signs in. The only public pages are customer-facing ones: lead forms, booking pages, invoice and quote links, and webhooks.

| Workspace role | Can do |
|---|---|
| **Owner** | Everything, including licence and workspace ownership |
| **Admin** | Everything in Settings: team, apps, integrations, branding, backups |
| **Member** | Uses the apps they have been given, with the role set for each |

Each person also has a role inside each app, for example:

| App | Roles |
|---|---|
| CRM | Manager, Branch, Sales, Technician (Repair pack) |
| Invoice | Accountant, Sales, Viewer |
| Accounts | Accountant, Staff, Viewer |
| Inventory | Manager, Staff, Viewer, plus plant roles with the Private Label Plant pack |
| Projects, HR, Email, Calendar | Manager, Member |

- Admins add people under **Settings → Team** and choose which apps each person can open.
- Deactivating someone, changing their role or resetting their password signs them out everywhere immediately.
- The last active admin can't be demoted, deactivated or deleted.
- After 5 failed sign-ins, that email is locked for 15 minutes from that IP.
- Passwords are hashed with scrypt.

**Locked out of the admin account?** On the server:

```bash
docker compose exec crm node scripts/reset-password.mjs admin@example.com 'NewPassword123' --admin
```

---

## CRM in detail

### Pipeline stages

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

### Lead page: comments, files & tasks

Clicking a lead opens its own page (`/leads/<id>`) with contact details, custom fields, ad tracking, and three tabs:

- **Activity** — team comments plus automatic stage-change history.
- **Tasks** — to-dos with due date and assignee. Everyone's open tasks are on the **Tasks** page (overdue → today → upcoming).
- **Files** — drag-and-drop attachments up to 15 MB each. Files are stored next to the database (`/data/uploads` in Docker, so the `crm-data` volume backs them up too). Only images and PDFs preview in the browser; everything else downloads.

Behind Nginx, allow uploads: `client_max_body_size 20m;`

### WhatsApp webhook

After adding your WhatsApp credentials in Settings, set the webhook in the Meta developer console:

- **URL:** `https://suite.yourdomain.com/api/whatsapp/webhook`
- **Verify token:** the value in Settings → WhatsApp → Verify Token
- Also set the **App Secret** (Meta app → Settings → Basic) in Settings → WhatsApp, so the CRM rejects webhook calls that aren't signed by Meta.

Meta Lead Ads use `https://suite.yourdomain.com/api/meta/leads/webhook`; set the Page ID and token under Settings → Meta.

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

### Custom lead fields

Admins add their own lead fields in **Settings → Custom lead fields**: text, long text, number, link, dropdown or date. They show on every lead under **Details**, any team member can edit them, and they can be renamed or reordered without breaking anything (each field keeps a fixed key).

Website submissions fill them automatically when a form field has the same name or key (e.g. a form field "Website or Instagram Link" fills the custom field of that name). In the WordPress plugins, each custom field also appears in the mapping list so you can map it explicitly. API senders can pass `"custom": { "<key>": "value" }`.

### Website lead tracking (WordPress forms, any site, custom code)

Full setup with copy-paste code is in **Settings → Website lead tracking**. In short:

1. **Add the script to every page** of the website: `<script src="https://crm.yourdomain.com/crm-track.js" async></script>`
   It stores UTM parameters and click IDs as first-touch and last-touch cookies for 90 days, sets Meta `_fbc` / `_fbp`, and fills hidden form fields automatically.
2. **Send leads to the CRM**, one of:
   - **WordPress:** install one of the two plugins from Settings → Website & tracking. Both send Contact Form 7, WPForms, Elementor Pro, Gravity Forms, Ninja Forms, Fluent Forms, Formidable, Forminator, Everest Forms, SureForms and Divi entries, with field mapping, stage / owner / tags, a condition per form, a delivery log, automatic retry and the tracking script.
     - **DBS Easy Form**: also builds forms. Updates itself from the CRM. Packaged in `integrations/wordpress/dbs-easy-form/`.
     - **CRM Lead Sync**: only connects existing form plugins. Gravity Forms keeps its feeds (Form → Settings → CRM Lead Sync). Source: `integrations/wordpress/crm-lead-sync/`; installable zip: `integrations/wordpress/crm-lead-sync.zip`.
   - **Any form, no code:** use `crm-track.js` with `data-capture="all"`. Every form submission is also posted to the CRM.
   - **Custom site / backend / Zapier:** `POST /api/leads/inbound` with header `X-CRM-Key`, or `CRMTrack.submit({...})` in the browser.

Captured per lead: `utm_source/medium/campaign/term/content/id`, `utm_adgroup` (or adset), `utm_ad`, ad group / ad IDs, placement, network, device, match type, `gclid`, `gbraid`, `wbraid`, `fbclid`, `fbc`, `fbp`, `ttclid`, `msclkid`, GA client and session IDs, landing page, referrer, IP, user agent, Pixel event ID, form name, first-touch data, first/last name, city, state, PIN/ZIP, country, plus any other form fields. Everything shows under **Tracking** on the lead.

All of it is used for ad matching: Meta gets hashed email, phone, name, city, state, ZIP and country, plus `fbc`, `fbp`, IP and user agent. Google gets `gclid` / `gbraid` / `wbraid` and hashed email, phone and address.

**Google Analytics 4:** add the Measurement ID and API secret under **Settings → Google** to send `generate_lead`, `qualify_lead` and `close_convert_lead` (with the deal value). Only leads with a GA client ID from the website are sent, and no personal data is included. If the site already sends its own lead event to GA4, set the new lead event name to `off` so leads aren't counted twice.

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

## Updating, backups and rollback

Servers follow **releases** (tags such as `v2.0.0`), not raw `main`.

- **From the app:** after `scripts/install-updater.sh`, **Core settings → Update now** shows what's new and installs it, with a backup first.
- **From the server:** `bash scripts/update.sh` installs the newest release; `bash scripts/update.sh v1.2.3` installs a specific one, which is also how you roll back.
- **Ready-made image:** `docker compose pull && docker compose up -d`.

Database changes apply automatically on start and only ever add tables or columns; your data is never dropped.

**Backups:** a copy of the database is made every night and before every update in `/data/backups/` (the newest 14 are kept). Make or download one any time under **Settings → Data & logs**. Copy backups off the server too. Full details: [docs/OPERATIONS.md](docs/OPERATIONS.md).

### Publishing a new version

1. Bump `"version"` in `package.json` and commit.
2. `git tag vX.Y.Z && git push origin main --tags`

GitHub Actions builds the image as `ghcr.io/sonuprsd291/dbs-easy-suite:X.Y.Z` and `:latest`, and creates a release with notes.

---

## Development

```bash
npm install
node prisma/seed.mjs    # optional: a few demo leads
npm run dev             # http://localhost:3000; tables are created automatically
npm test
```

**Tech stack:** Next.js 16 (App Router, Turbopack), React, SQLite via `better-sqlite3`, Tailwind CSS and shadcn/ui, web-push, sharp, Docker with standalone output. Fonts: Plus Jakarta Sans and Nunito Sans.

Brand assets live in `public/brand/` (logo, mark, social preview) and `public/pwa/` (app icons). Every icon shares one set of colours and shapes, kept in `scripts/brand-glyphs.mjs`; redraw them with `scripts/suite-logo.mjs` and `scripts/pwa-icons.mjs`.

---

## More documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): Core, apps, packs and MCP, and the rules for adding a new app
- [docs/CLIENT-SETUP.md](docs/CLIENT-SETUP.md): setting up the suite on a client's server
- [docs/OPERATIONS.md](docs/OPERATIONS.md): updates, rollback, backups, restore and recovery
