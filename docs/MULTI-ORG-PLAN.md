# Multi-organisation plan: one deploy, many organisations, a licence key for each

Status: plan (nothing implemented yet). Owner: Marketing with DBS.

## Goal

Run the suite once (e.g. `suite.marketingwithdbs.com`) and let many organisations use it, each with its own data,
team, settings, integrations and licence. **No organisation can exist without a valid licence key.** The key is the
ticket that creates the organisation and decides its apps, seats and expiry, exactly as it does for a self-hosted
install today. Existing single-organisation self-hosted installs keep working unchanged.

## Decision: one SQLite database per organisation, selected per request

Two ways to do multi-tenancy were weighed:

| | Shared database, `orgId` column on every table | **One database file per organisation (chosen)** |
|---|---|---|
| Code change | Every query in ~200 files (`lib/db.ts` alone has 236 prepared statements, hundreds of tables, 22 `let ready` schema blocks) gets a tenant filter | One place: `getDb()` returns the current organisation's connection. Existing SQL stays as it is |
| Isolation | One forgotten `WHERE orgId = ?` leaks another business's leads or invoices | Physical: a query can only ever see its own file |
| Backups, restore, export, delete, move to self-hosted | Per-row surgery | Copy or delete one folder; the current backup, restore and `move-from-crm` tooling already works on a file |
| Fit with licences | New concept | A licence already means "one install"; it now means "one organisation" |
| Scale | Better past thousands of tenants | Fine for hundreds of SMB organisations on one VPS (SQLite in WAL, one open handle each, LRU-closed when idle) |
| Risk | Months of rewrite and regression | A context-propagation spike (below) plus a handful of shared singletons to fix |

Postgres is not needed for this step. `docs/ARCHITECTURE.md` rule 6 ("Postgres before the second module") is
superseded by this plan: the per-organisation file model keeps every module unchanged.

## How a request finds its organisation

1. **Host → organisation.** Each organisation gets `<slug>.<PLATFORM_DOMAIN>` (wildcard DNS and certificate) and
   may add custom domains later (`crm.client.com` CNAME → platform). A small **registry database**
   (`/data/registry.db`) maps hosts to organisations.
2. **Request context.** A custom Node server (`server.ts`, wrapping Next's request handler, still built with
   `output: "standalone"`) resolves the host, looks up the organisation and runs the whole request inside
   `AsyncLocalStorage`. `lib/tenant.ts` exposes `currentOrg()`; `getDb()` in `lib/db.ts` opens or reuses that
   organisation's `crm.db`. Unknown host → the platform landing/start page; suspended organisation → a locked page.
3. **Legacy mode.** With no `PLATFORM_DOMAIN`, the server runs exactly as today: one implicit organisation whose
   database is `DB_PATH`. Clients who self-host see no change and need no migration.
4. **Sessions.** The session payload gains `org`. A cookie is only accepted for the organisation it was issued for
   (cookies are host-scoped already; this closes custom-domain and subdomain edge cases).

**Spike first (day 0–1):** prove that `AsyncLocalStorage` set in the custom server is visible inside App Router
route handlers, server components and `after()` under the production standalone build. If it is not, fall back to
`proxy.ts` stamping an `x-org` header and a `withOrg(req, fn)` wrapper applied to route handlers by codemod. The rest
of the plan is identical either way.

## Storage layout

```
/data
  registry.db                     organisations, hosts, licences, operator audit
  .session-secret                 shared signing key (payload carries org)
  orgs/<slug>/
    crm.db  crm.db-wal  crm.db-shm
    uploads/   wa-media/   backups/
```

Everything that today derives a path from `DB_PATH` (`UPLOAD_DIR`, `BACKUP_DIR`, WhatsApp media, bottling files)
derives it from `currentOrg().dir` instead. A legacy install maps `orgs/<default>` to the existing `/data` paths.

## Registry schema (`lib/registry.ts`)

```sql
Org        (id, slug UNIQUE, name, status 'active'|'suspended'|'deleted', dir, createdAt, lastActiveAt, operator 0|1)
OrgHost    (host UNIQUE, orgId, primary 0|1, verifiedAt)          -- slug.<platform> plus custom domains
OrgLicence (licenceId UNIQUE, orgId, key, issued, expires, activatedAt)  -- a key activates one organisation, once
OperatorAudit (id, actorUserId, orgId, action, detail, createdAt)
```

The registry holds no business data. Each organisation's own `Settings` keeps `licence.key` as today, so
`lib/licence.ts` keeps working per organisation; the registry only enforces "one key, one organisation".

## Licence changes (`lib/licence.ts`)

- **Payload v2** adds `org` (the slug the key was issued for) and `platform` (the platform domain). v1 keys stay
  valid for self-hosted installs. Reading a v1 key on the platform is refused with a clear message.
- **Creating an organisation requires a key.** `/start` (public page on the bare platform host): paste key → verify
  signature, version, `platform`, not expired, `licenceId` unused in the registry → create `Org`, `OrgHost`,
  `OrgLicence`, the folder and database → first admin form (reuse `createFirstAdmin`) → sign in on
  `https://<slug>.<platform>`. Reserved slugs: `www`, `api`, `connect`, `erp`, `admin`, `status`, `start`.
- **Renewal** stays where it is (Core settings → licence): a new key for the same `org` replaces the old one;
  the registry records the new `licenceId`. A key for a different `org` is refused.
- **Issuer semantics change.** Today `isIssuer()` (private key present) unlocks every app. On the platform the
  private key is present for every organisation's request, so this must become `isIssuerOrg()` = key present
  **and** `currentOrg().operator`. Only the operator's own organisation gets "every app"; every other
  organisation is judged by its key.
- **Status checks** (`/api/system/licence/status`) stay for self-hosted installs. Organisations on the platform
  verify in-process (the registry is local), so the 14-day lock never affects them.
- **Seats** (`seatLimit`) and **apps** (`enabledModules`) already read per database, so they are per organisation.

## Work that touches shared process state

These are the only places where "one process = one business" is assumed. Each is a small, mechanical change.

| Area | Today | Change |
|---|---|---|
| `lib/db.ts` `_db` singleton | one connection | `Map<orgId, Database>` with idle-close LRU (e.g. 200 open, close after 30 min idle); `migrate()` runs on first open of each file |
| 22 `let ready = false` schema guards (`lib/branches.ts`, `lib/invoice-db.ts`, `lib/hr-db.ts`, packs, …) | once per process | `ensureSchema(db, "branches", sql)` keyed by connection, provided by `lib/db.ts` |
| Module-level caches (`statusCache` in licence, `pendingChecks`, token caches in `lib/api-tokens.ts`, push, gst-lookup, team-performance, …) | process-wide | key by `orgId` or move into the org's database; audit list is `grep -n "^let \|new Map<" lib` |
| `process.env.APP_URL` (11 reads) and `NEXT_PUBLIC_APP_URL` (9) | one public URL | `orgUrl()` from `currentOrg()` primary host; `APP_URL` remains the legacy fallback |
| `instrumentation.ts` timers (tasks, automations, recurring invoices, books, digests, backups, Meta sync, …) | run once | each tick does `forEachActiveOrg(org => als.run(org, job))`, staggered, errors isolated per organisation, skipped when the organisation's licence is locked or it has been idle for days |
| `lib/backup.ts` | one file | per organisation folder; operator-level nightly copy of `registry.db` |
| `scripts/*.sh`, `doctor.sh`, `update.sh` | one DB | back up `registry.db` plus every `orgs/*/crm.db` before an update |
| `lib/session.ts` | `{uid, role, ver, exp}` | add `org`; `verifySession` in `proxy.ts` compares it with the host's organisation |
| Webhooks (`/api/whatsapp/webhook`, `/api/meta/leads/webhook`, `/api/meta/relay`) | one install | unchanged: each organisation gives Meta its own host URL; the connect service already routes by install URL |
| OAuth / MCP metadata (`lib/mcp/oauth-meta.ts`) | derived from request origin | unchanged, already per host |
| Google sign-in redirect | per install via connect service | unchanged (connect service handoff), register each organisation's host as an allowed return target |
| Rate limiting (MCP 120/min per token, login) | per process | add per-organisation buckets so one organisation cannot starve others |

## Operator console (inside the operator organisation, Core settings → Organisations)

- List: slug, name, hosts, licence status and days left, seats used, database size, last active.
- Actions: issue or renew a key (existing `/api/system/licence/issue`), suspend or resume, add or remove a custom
  domain, export (zip of the folder), delete after a 30-day soft-delete, open the organisation's sign-in page.
- No impersonation: operator staff never see an organisation's data without an account in that organisation.
- Every action lands in `OperatorAudit`.

## Rollout phases

| Phase | Scope | Done when |
|---|---|---|
| 0. Spike | Custom server + `AsyncLocalStorage` under standalone build; two throwaway orgs | A route handler and a server component return different data for two hosts in one process |
| 1. Tenant core | `lib/tenant.ts`, `lib/registry.ts`, per-org `getDb()`, `ensureSchema`, path derivation, legacy mode default | Unit tests: isolation (org A never reads org B), legacy mode byte-identical behaviour; existing `npm test` green |
| 2. Licence v2 + onboarding | Payload v2, `/start` flow, key uniqueness, `isIssuerOrg`, renewal rules | An org cannot be created without a key; a used key is refused; operator org still has all apps |
| 3. Hosts and sessions | Wildcard subdomains, custom domains, `org` in session, `orgUrl()` everywhere `APP_URL` was read | Links in emails, invoices, push and PWA manifest point at the organisation's host |
| 4. Background jobs and files | `forEachActiveOrg` in `instrumentation.ts`, per-org uploads/media/backups, update scripts | Nightly backups exist per org; automations fire only for licensed orgs |
| 5. Operator console | Screens and APIs above, audit | Issue → paste → first admin → working org, all from the UI, in under five minutes |
| 6. Hardening and migration | Per-org rate limits, disk quota warnings, connection LRU tuning, `scripts/import-org.sh` to lift an existing self-hosted `/data` into `orgs/<slug>/` | A current client install is moved to the platform with DNS only, no data loss |

Rough effort: phase 0–1 one week, phases 2–3 one week, phases 4–5 one week, phase 6 ongoing. Each phase ships
behind `PLATFORM_DOMAIN`; self-hosted installs never see it.

## Configuration

```env
# Platform mode (absent = legacy single organisation, today's behaviour)
PLATFORM_DOMAIN=suite.marketingwithdbs.com   # organisations live at <slug>.suite.marketingwithdbs.com
OPERATOR_ORG=dbs                              # the operator's own organisation (issuer, operator console)
LICENCE_PRIVATE_KEY=...                       # unchanged; only unlocks apps for OPERATOR_ORG
DATA_DIR=/data                                # registry.db and orgs/ live here (DB_PATH is legacy-only)
ORG_MAX_OPEN_DBS=200
ORG_IDLE_CLOSE_MIN=30
```

Reverse proxy: wildcard `*.suite.marketingwithdbs.com` plus the bare host, certificate via DNS-01
(Caddy or certbot DNS plugin). Custom domains terminate at the same proxy and are added per organisation.

## Risks and how they are handled

- **Context propagation fails** in some Next code path → caught by the phase-0 spike; the header + wrapper fallback
  is mechanical.
- **A shared cache leaks across organisations** → the `grep` audit above is a phase-1 checklist item, and the
  isolation test runs two organisations through every module's smoke path.
- **One organisation fills the disk** → per-org size in the console, soft quota warning, hard stop on uploads.
- **Many open SQLite handles** → LRU with idle close; WAL files are checkpointed on close.
- **Issuer unlocks every org** → `isIssuerOrg()` is a phase-2 blocker test, not an afterthought.
- **Google OAuth needs a fixed redirect URI** → already solved by the connect service handoff; only the return-host
  allow-list grows.

## Out of scope for this plan

Cross-organisation reporting, a shared user who belongs to several organisations (one email can register in
several organisations; they are separate accounts), and billing/payments for licences (keys stay issued by hand or
from the operator console).
