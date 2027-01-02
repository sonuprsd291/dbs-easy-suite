# DBS Easy Suite architecture: Core plus modules

One codebase, one deploy, one login, one customer list. Products are modules on top of Core.

## Core (always on)
Login and sessions, users and roles, contacts and companies, settings and branding, notifications and sound,
audit log, backups, public API and webhooks. Code: `lib/auth.ts`, `lib/session.ts`, `lib/db.ts` (Contact,
Company, Settings, User), `lib/notifications.ts`, `app/settings`, `app/users`, `app/contacts`, `app/account`.

## Modules
Registered in `lib/modules.ts`. Enabled set is stored in Settings key `modules.enabled` (JSON array). Missing
key = all available modules on, so existing installs are unchanged.

| id | Product | Status |
|----|---------|--------|
| crm | DBS EasyCRM: leads, pipeline, inbox, tasks, automations, gamification | live |
| invoice | DBS Easy Invoice | built (branch feature/invoice): GST quotes + invoices, PDF, share link, payments; lib/gst.ts, lib/invoice-db.ts, lib/invoice-pdf.ts, /invoices, /i/<token> |
| inventory | DBS Easy Inventory | planned |
| calendar | DBS Easy Calendar | built (off by default): meetings with repeats, reminders, team guests and customer links; Month/Week/Day/List; team free/busy; read-only dates from CRM, Projects, HR and Invoice; public booking pages that create a lead; .ics feed. lib/calendar-time.ts (IST time, repeats, free slots), lib/calendar-db.ts, lib/calendar-api.ts, /calendar, /api/cal, /b/<slug>, /b/x/<token> |
| whatsapp | DBS Easy WhatsApp | built (off by default): broadcasts to live segments at a set time, opt-in and opt-out records, quiet hours, a weekly limit per person, follow-ups by what people did, and the leads and sales each broadcast brought; automated series with triggers, waits, button answers and stop on reply; what Meta charged; an overview with a period's results, what's running and Meta's own warnings (lib/wa-overview.ts, lib/wa-health.ts); analytics by message, template and audience (lib/wa-analytics.ts). Sends through the CRM's WhatsApp connection and opens chats in the CRM: no inbox of its own. While it is on, people who have it use it in place of the CRM's Broadcasts page. lib/wa-marketing.ts (drafts, audiences, results), lib/wa-sequences.ts (automated messages; their sends are BroadcastRecipient rows under a Broadcast with app = 'sequence'), lib/marketing/triggers.ts (what starts a series, shared with Email), lib/marketing/journeys.ts (the one place that knows both marketing apps: a series that ends unanswered carries on in the other, and a reply in one stops both), lib/broadcast.ts (sending, shared with the CRM), lib/wa-marketing-rules.ts, lib/wa-consent.ts, /whatsapp, /api/wa |

## Rules for a new module
1. Register it in `lib/modules.ts` and set `available: true` when shippable.
2. Give its nav items `module: "<id>"` in `components/layout/sidebar.tsx`.
3. Keep its pages under `app/<route>`, its components under `components/<module>`, its logic in
   `lib/<module>*.ts`, and its tables in their own schema block in `lib/db.ts` (`CREATE TABLE IF NOT EXISTS`).
4. Modules never import each other. Share data through Core (Contact and Company ids).
5. Link to Core records by `contactId` / `companyId`, never copy customer details.
6. Database moves to Postgres before the second module ships (SQLite is fine for CRM alone).

## Shared marketing (`lib/marketing/`)
Used by every marketing app, so audiences and results mean the same thing in each.
- `segments.ts`: saved filters over contacts, leads, payments and message activity, worked out when used. `fields.ts` lists the filters.
- `lib/email-blocks.ts` builds emails from blocks: the design is kept as a comment inside the body and removed before sending, so a body is always plain HTML to everything else.
- `attribution.ts`: which message gets the credit for a lead, a won deal or a sale. `outcomes.ts` reads those from the CRM and Billing.
- `options.ts`: what a filter can offer this person. `visible.ts`: which results they may see. Screens: `components/marketing/`.

## Ads in the CRM (`/crm/paid`)
Google and Meta spend beside the CRM's leads and sales, for admins. The DBS Marketing Hub talks to the ad platforms; the CRM
reads one client at a time from it, with a key per client (`lib/paid-hub.ts`), and matches leads to campaigns in
`lib/paid-rules.ts`. A lead's page shows its campaign and about what it cost. Ad changes are approved in the Hub. Paths say
"paid" because ad blockers stop `/ads/`. An ad account that sent nothing shows a dash and why ("Not connected", "No data in
this period"), never ₹0, and its leads don't count in the cost per lead. The Hub marks it. It also marks which days it read
another client's CRM for: unread, the page shows the ad platforms' own leads instead of 0; partly read, no cost per lead.
Campaign figures cover the 7 days before the Hub last read them, whatever period is chosen. Those days stand over the list;
when Google's and Meta's differ, each gets its own list.

## Industry packs

A pack adds features for one kind of business (e.g. repair centres) to an app, without changing the base.

- **Registered as a module** in `lib/modules.ts` with `pack: { requires, business }`. Off by default; it turns on
  only when the licence includes it and an admin switches it on in Core settings → Workspace → Products.
  Switching its app off switches the pack off too. People follow the app's access (repair → CRM).
- **Own code and data:** `lib/packs/<id>/` (tables, rules), `app/api/<id>/` (API, mapped to the pack in
  `lib/apps.ts`), `components/packs/<id>/` (screens), pages under the app's folder (e.g. `app/crm/repair`).
  Its tables link to base records by id (e.g. `RepairJob.leadId`); the base never reads them.
- **Slots, not edits:** `components/packs/registry.tsx` lists what each pack adds: menu items, lead tabs,
  lead header badges, Home cards, settings sections, and pack-only roles with their start page. Base screens
  render whatever the switched-on packs list; with a pack off, its slots are empty.
- **Shared services:** packs use the base's permissions (`lib/access.ts`), activity timeline (lead notes),
  notifications, audit log and UI parts, so everything looks and behaves the same.
- **Hand-offs between apps** use generic base features, e.g. Billing picks up lines from
  `sessionStorage["invoice.prefill"]` when opened with `?prefill=1`.

First pack: **Repair Service** (`repair`): devices booked in on a lead, job statuses, technicians
(CRM role "Technician", sees only their jobs), parts and services, printable job sheet, invoice from a job.

## AI assistants (MCP)
- `/api/mcp` (`lib/mcp/server.ts`) lets an assistant work as the signed-in person. Billing, CRM and contacts tools are in `lib/mcp/tools.ts`; every other app and pack has its own `lib/mcp/tools-<app>.ts`; shared helpers are in `kit.ts`.
- A tool never touches the database. It calls the app's own route handler with `ctx.call`, so permissions, validation, notifications and audit are the same as in the app. Give the real API path: it decides which app's access is checked.
- `app` (and `feature`) decide when a tool is listed. Tools that change something are listed only on connections with write access.
- Tools take and return rupees, in fields ending `_rupees`. Convert with `paise()` and `money()`, naming every amount the route returns.
- Nothing may reach a customer: make drafts, and refuse changes that would email or message one. Leave out private links, tokens, ID numbers and bank details.
- A new app adds its tools file, spreads it into `TOOLS`, and gets a scenario in `tests/mcp.test.ts`.

## Deployment
Existing installs keep URLs, database and Docker setup. No data migration is needed.
