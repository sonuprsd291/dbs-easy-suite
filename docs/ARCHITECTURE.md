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

## Rules for a new module
1. Register it in `lib/modules.ts` and set `available: true` when shippable.
2. Give its nav items `module: "<id>"` in `components/layout/sidebar.tsx`.
3. Keep its pages under `app/<route>`, its components under `components/<module>`, its logic in
   `lib/<module>*.ts`, and its tables in their own schema block in `lib/db.ts` (`CREATE TABLE IF NOT EXISTS`).
4. Modules never import each other. Share data through Core (Contact and Company ids).
5. Link to Core records by `contactId` / `companyId`, never copy customer details.
6. Database moves to Postgres before the second module ships (SQLite is fine for CRM alone).

## Deployment
Existing installs keep URLs, database and Docker setup. No data migration is needed.
