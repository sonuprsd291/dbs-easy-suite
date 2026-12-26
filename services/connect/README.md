# DBS connect service

Lets every self-hosted DBS Easy Business Suite install connect its accounts with one button, using **apps owned by DBS**.
Customers never create an app, a client ID, a token or a webhook.

| Button in the suite | Where | Provider app | What the install gets |
|---|---|---|---|
| Continue with Facebook | Core settings → Instagram & Facebook, Meta | Meta (Login for Business) | Page token (Social inbox, Instant Form leads), Pixel + token (Conversions API) |
| Connect with Facebook | Core settings → WhatsApp | Meta (Embedded Signup) | WhatsApp number, business token |
| Continue with Google | Settings → Marketing → Google | Google | One refresh token for the products the person ticks: Ads conversions, Ads reports, Analytics, Search Console, Merchant Center, Business Profile |
| Let the team sign in with Google | Core settings → Google sign-in | Google | The person's verified email, per sign-in |
| Continue with Microsoft | Core settings → Email & push | Microsoft | Refresh token to send mail as that Outlook / Microsoft 365 mailbox |
| Continue with Zoho | Core settings → Email & push | Zoho | Refresh token, data centre and account id to send mail as that Zoho Mail mailbox |
| Continue with LinkedIn | Core settings → LinkedIn | LinkedIn | Access token (incl. posting to the person's own profile) and profile |

A provider left empty in `.env` is off: its button doesn't show on any install (installs read `/health`).

```
Install (crm.client.com)               Connect service (connect.marketingwithdbs.com)              Provider
  Settings → Continue with …   ─▶ /start ─▶ sign-in dialog ───────────────────────────────────────────▶
  /settings/connect?kind&handoff ◀── /cb, /cb/google, /cb/microsoft, /cb/zoho, /cb/linkedin, /wa/finish
  POST /exchange (nonce) ─────────▶ hands over the result once
  POST /register (Meta only) ─────▶ remembers which install owns which Page / IG / WABA
  /api/meta/relay ◀──── signed POST ── /webhook ◀──────────────────────────────────────────── Meta webhooks
  POST /token (refresh token) ────▶ fresh Google / Microsoft / Zoho / LinkedIn access token (the client secrets stay here)
```

Tokens are never stored by the service. It keeps `DATA_DIR/routes.json` (Meta asset id → install URL + relay secret),
`DATA_DIR/installs.json` (each install's admin emails for alerts) and Meta events waiting for delivery (`DATA_DIR/queue`).

## Run

Node 18+, no dependencies:

```bash
cd services/connect
cp .env.example .env   # fill in
node --env-file=.env server.js
```

Or with Docker (`docker compose up -d` in this folder). Put it behind HTTPS at `https://connect.marketingwithdbs.com`
(proxy to `127.0.0.1:3300`). Check it with `https://connect.marketingwithdbs.com/health`.

| Variable | What |
|---|---|
| `PUBLIC_URL` | The service's own https address (no trailing slash) |
| `ALLOWED_INSTALLS` | Comma list of install hosts (`crm.client.com,*.example.com`). Required in production: with it empty nobody can connect unless `ALLOW_ANY_INSTALL=1` (development only, since any https host could then collect a person's tokens) |
| `DATA_DIR` | Where `routes.json`, `installs.json`, `queue/` and `failed/` live (keep it on a volume) |
| `ALERT_EMAIL` | Who is emailed when an install stops receiving events (the install's own admins are emailed too) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Mail server for alerts. Port 465 = TLS; other ports use STARTTLS. Without these, alerts are only logged |
| `ALERT_AFTER_MIN`, `MAX_RETRY_HOURS` | Optional: email after an install has been unreachable this long (default 10), keep retrying this long (default 36) |
| `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `FB_CONFIG_ID`, `WA_CONFIG_ID`, `GRAPH_VERSION` | Meta app |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth client |
| `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | Microsoft Entra app |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET` | Zoho API Console client |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | LinkedIn app |

Installs use `https://connect.marketingwithdbs.com` by default. Override per install with the `META_CONNECT_URL`
environment variable or the `meta.connectUrl` setting.

The one-click buttons are hidden unless the install's `.env` has `EASY_CONNECT=on`. Connections made earlier keep working.

## Delivery and alerts

Every Meta event is saved to `DATA_DIR/queue` **before** Meta is told it arrived (if saving fails, Meta is told to retry).
It is then delivered to its install in order and retried for 36 hours (after 10 s, 30 s, 1, 2, 5, 10, 15 and 30 minutes,
then every 30 minutes), across restarts of the service.

- **Install unreachable** (no answer, 502/503/504): its events wait in order. After 10 minutes `ALERT_EMAIL` and the
  install's admins are emailed, again every 6 hours while it lasts. When it is back, they get a "receiving again" email,
  and the install's admins get a bell notification and an email from the Suite itself.
- **Install answers with an error** for one event (e.g. a lead it can't import): that event is retried about 8 times over
  an hour without holding up the others.
- **Not delivered** (36 hours passed, or the install refused the signature): the event is moved to `DATA_DIR/failed`
  and the same people are emailed (at most once an hour per install). Leads can be fetched again in the Suite
  (Settings → Meta → Fetch missed leads); messages and comments can't.

`/health` shows `waiting` (events queued), `unreachable` (installs down) and `alerts` (email set up).

## Meta app (once, by DBS)

1. **Business verification** of the DBS business portfolio (Business Settings → Security centre).
2. **Create the app** (type Business) at developers.facebook.com. Add use cases:
   - *Messenger from Meta* and *Instagram API with Facebook Login* (DMs, comments)
   - *Capture & manage ad leads* (Instant Forms)
   - *Connect with customers through WhatsApp* (Embedded Signup); register as a **Tech Provider**.
3. **Facebook Login for Business → Configurations → Create**: login variation *General*, token type **System-user access token**
   (does not expire), assets *Pages*, *Instagram accounts* and *Pixels*, permissions:
   `pages_show_list, pages_messaging, pages_manage_metadata, pages_read_engagement, pages_manage_engagement,
   instagram_basic, instagram_manage_messages, instagram_manage_comments, leads_retrieval, ads_management, business_management`.
   Copy the configuration id into `FB_CONFIG_ID`.
4. **WhatsApp → Embedded Signup → Create configuration** with `whatsapp_business_management, whatsapp_business_messaging`.
   Copy its id into `WA_CONFIG_ID`. Meta fixes its token at 60 days; installs renew it every 30 days through this
   service (`POST /meta/refresh`), so it never runs out while the install is running.
5. **Valid OAuth redirect URI**: `https://connect.marketingwithdbs.com/cb`. **Allowed domains for the JavaScript SDK**:
   `connect.marketingwithdbs.com`.
6. **Webhooks**: callback `https://connect.marketingwithdbs.com/webhook`, verify token = `META_VERIFY_TOKEN`.
   - Page: `messages, message_echoes, messaging_postbacks, feed, leadgen`
   - Instagram: `messages, comments`
   - WhatsApp Business Account: `messages` (plus `history, smb_message_echoes, smb_app_state_sync` for coexistence)
7. **App Review** for Advanced Access to every permission above (screencast of the install's Settings → Continue with
   Facebook flow and of replying from the inbox), then switch the app to **Live**.

Until App Review is approved, only people with a role on the app (admins, developers, testers) can connect.

## Google app (once, by DBS) — free

1. console.cloud.google.com → new project **DBS Connect** → **APIs & Services → Library**, enable:
   **Data Manager API**, **Google Ads API**, **Google Analytics Data API**, **Google Analytics Admin API**,
   **Google Search Console API**, **Web Search Indexing API**, **Merchant API**, and the Business Profile APIs
   (**My Business Account Management**, **My Business Business Information**, **Business Profile Performance**,
   **My Business Notifications**, **My Business Verifications**, **My Business Place Actions**; **Google My Business**
   (v4, reviews and posts) can only be enabled after Business Profile API access is approved). In Cloud Shell:
   `gcloud services enable datamanager.googleapis.com googleads.googleapis.com analyticsdata.googleapis.com
   analyticsadmin.googleapis.com searchconsole.googleapis.com indexing.googleapis.com merchantapi.googleapis.com
   mybusinessaccountmanagement.googleapis.com mybusinessbusinessinformation.googleapis.com
   businessprofileperformance.googleapis.com mybusinessnotifications.googleapis.com mybusinessverifications.googleapis.com
   mybusinessplaceactions.googleapis.com --project <project-id>`
2. **Google Auth Platform → Branding**: app name, support email, logo, home page and privacy policy on marketingwithdbs.com;
   authorised domain `marketingwithdbs.com`.
3. **Audience**: External. **Data access**: add `openid`, `email` and these scopes (all *sensitive*, none *restricted*):
   `.../auth/datamanager` (Ads conversions), `.../auth/adwords` (Ads), `.../auth/analytics.readonly`,
   `.../auth/webmasters` (Search Console, incl. sitemaps), `.../auth/indexing` (URL indexing; Google allows it for job
   posting and livestream pages only), `.../auth/content` (Merchant Center), `.../auth/business.manage` (Business Profile).
4. **Clients → Create client → Web application**. Authorised redirect URI: `https://connect.marketingwithdbs.com/cb/google`.
   Copy the ID and secret into `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
5. **Publish app**, then **verification**: all these scopes are *sensitive* (not restricted), so Google checks the
   branding and a short demo video per scope; there is no paid security assessment. Until verified, add testers under
   Audience (team sign-in works for anyone, as it only asks for `email`).
6. Extra access some products need (free):
   - **Google Ads**: reports and management need a **developer token** (Google Ads → Tools → API Center, apply for
     Basic access). Conversions through the Data Manager API don't.
   - **Business Profile**: request API access with Google's **Business Profile API access form** (1–3 weeks). Until it
     is approved, set `GOOGLE_PRODUCTS=conversions,ads,analytics,searchconsole,merchant` so the sign-in doesn't ask for it.

`GOOGLE_PRODUCTS` (optional, comma list of conversions, ads, analytics, searchconsole, indexing, merchant, business)
limits which products the sign-in asks for. Empty = all seven.

Gmail sending is deliberately not offered: it needs a *restricted* scope and a paid yearly assessment. Gmail users keep
SMTP with an App Password.

## Microsoft app (once, by DBS) — free

1. entra.microsoft.com → **App registrations → New registration**: name **DBS Connect**, supported accounts
   **Accounts in any organizational directory and personal Microsoft accounts**, redirect URI (Web)
   `https://connect.marketingwithdbs.com/cb/microsoft`.
2. **API permissions → Microsoft Graph → Delegated**: `openid, email, profile, offline_access, User.Read, Mail.Send`.
3. **Certificates & secrets → New client secret** (24 months; set a reminder to renew). Copy the *value* into `MS_CLIENT_SECRET`
   and the Application (client) ID into `MS_CLIENT_ID`.
4. **Branding & properties → Publisher verification** with the DBS Microsoft Partner (MPN) ID, so customers see a verified
   publisher and their Microsoft 365 admins can allow the app. Some companies require their admin to approve the app once.

## Zoho app (once, by DBS) — free

1. api-console.zoho.com (sign in with the DBS Zoho account) → **Add client → Server-based Applications**.
   Name **DBS Connect**, homepage `https://marketingwithdbs.com`, redirect URI `https://connect.marketingwithdbs.com/cb/zoho`.
2. Open the client → **Settings → Multi-DC**: switch on every data centre (India, US, EU, Australia, Japan, Canada,
   Saudi Arabia, UK, China), so customers on any Zoho region can sign in.
3. Copy the client ID and secret into `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`.

The sign-in asks for `ZohoMail.accounts.READ` and `ZohoMail.messages.CREATE` only. No review is needed. Zoho's paid
Mail plans (Mail Lite, Premium, Workplace) include API access. Zoho doesn't say clearly whether the Forever Free plan
does, so test with a free account before offering it to free-plan users. Zoho has no Reply-To field: replies go to the
connected mailbox.

## Email for every other provider

Hostinger, Titan, GoDaddy, Google Workspace, Rediffmail Pro, cPanel hosts and the rest have no sign-in for outside
apps. The suite's **smart setup** (Core settings → Email & push) asks only for the email address and password, finds
the SMTP server from the domain's MX records, tests it and sends a test email. Manual SMTP fields with a provider table
are still there.

## LinkedIn app (once, by DBS) — free

1. linkedin.com/developers → **Create app**, linked to the DBS company page; verify it from the page.
2. **Products**: add **Sign In with LinkedIn using OpenID Connect** and **Share on LinkedIn** (both instant). The sign-in asks
   for `openid profile email w_member_social`. Posting to company pages needs the **Community Management API**, which
   LinkedIn only grants to a separate app with no other products.
3. **Auth**: redirect URL `https://connect.marketingwithdbs.com/cb/linkedin`. Copy the client ID and secret into
   `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`.

LinkedIn tokens last 60 days; the suite shows when to sign in again. Lead Gen Forms and the Conversions API need extra
LinkedIn products (applied for separately) and aren't built yet.
