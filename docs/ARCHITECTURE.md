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

## Rules for a new module
1. Register it in `lib/modules.ts` and set `available: true` when shippable.
2. Give its nav items `module: "<id>"` in `components/layout/sidebar.tsx`.
3. Keep its pages under `app/<route>`, its components under `components/<module>`, its logic in
   `lib/<module>*.ts`, and its tables in their own schema block in `lib/db.ts` (`CREATE TABLE IF NOT EXISTS`).
4. Modules never import each other. Share data through Core (Contact and Company ids).
5. Link to Core records by `contactId` / `companyId`, never copy customer details.
6. Database moves to Postgres before the second module ships (SQLite is fine for CRM alone).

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

## Deployment
Existing installs keep URLs, database and Docker setup. No data migration is needed.
