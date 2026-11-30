# DBS Meta connect service

Lets every self-hosted DBS Easy Business Suite install connect Facebook Pages, Instagram and WhatsApp with
**"Continue with Facebook"**, using **one Meta app owned by DBS**. Customers never create a Meta app, a token or a webhook.

```
Install (crm.client.com)            Connect service (connect.marketingwithdbs.com)          Meta
  Settings → Continue with Facebook ─▶ /start ─▶ Facebook Login for Business / Embedded Signup ─▶
  /settings/meta-connect?handoff ◀──── /cb, /wa/finish  (redirects back)
  POST /exchange (nonce) ────────────▶ hands over the Page / WhatsApp tokens once
  POST /register (ids, callback, secret) ▶ remembers which install owns which Page / IG / WABA
  /api/meta/relay ◀──── signed POST ── /webhook ◀──────────────────────────────────── all webhooks
```

Tokens are never stored by the service. It keeps only `DATA_DIR/routes.json` (asset id → install URL + relay secret).

## Run

Node 18+, no dependencies:

```bash
cd services/meta-connect
cp .env.example .env   # fill in
node --env-file=.env server.js
```

Or with Docker (see `docker-compose.yml` in this folder). Put it behind HTTPS at e.g. `https://connect.marketingwithdbs.com`.

| Variable | What |
|---|---|
| `PUBLIC_URL` | The service's own https address (no trailing slash) |
| `META_APP_ID`, `META_APP_SECRET` | The DBS Meta app |
| `META_VERIFY_TOKEN` | Any random string; also typed into the app's Webhooks settings |
| `FB_CONFIG_ID` | Facebook Login for Business configuration id (Pages + Instagram) |
| `WA_CONFIG_ID` | WhatsApp Embedded Signup configuration id |
| `GRAPH_VERSION` | Default `v21.0` |
| `ALLOWED_INSTALLS` | Optional comma list of install hosts (`crm.client.com,*.example.com`). Empty = any https host |
| `DATA_DIR` | Where `routes.json` lives (keep it on a volume) |

Installs use `https://connect.marketingwithdbs.com` by default. Override per install with the `META_CONNECT_URL`
environment variable or the `meta.connectUrl` setting.

## Meta app setup (once, by DBS)

1. **Business verification** of the DBS business portfolio (Business Settings → Security centre).
2. **Create the app** (type Business) at developers.facebook.com. Add use cases:
   - *Messenger from Meta* and *Instagram API with Facebook Login* (DMs, comments)
   - *Capture & manage ad leads* (Instant Forms)
   - *Connect with customers through WhatsApp* (Embedded Signup); register as a **Tech Provider**.
3. **Facebook Login for Business → Configurations → Create**: login variation *General*, token type **System-user access token**
   (does not expire), assets *Pages* and *Instagram accounts*, permissions:
   `pages_show_list, pages_messaging, pages_manage_metadata, pages_read_engagement, pages_manage_engagement,
   instagram_basic, instagram_manage_messages, instagram_manage_comments, leads_retrieval, business_management`.
   Copy the configuration id into `FB_CONFIG_ID`.
4. **WhatsApp → Embedded Signup → Create configuration** with `whatsapp_business_management, whatsapp_business_messaging`.
   Copy its id into `WA_CONFIG_ID`.
5. **Valid OAuth redirect URI**: `https://connect.marketingwithdbs.com/cb`. **Allowed domains for the JavaScript SDK**:
   `connect.marketingwithdbs.com`.
6. **Webhooks**: callback `https://connect.marketingwithdbs.com/webhook`, verify token = `META_VERIFY_TOKEN`.
   - Page: `messages, message_echoes, messaging_postbacks, feed, leadgen`
   - Instagram: `messages, comments`
   - WhatsApp Business Account: `messages` (plus `history, smb_message_echoes, smb_app_state_sync` for coexistence)
7. **App Review** for Advanced Access to every permission above (screencast of the install's Settings → Continue with
   Facebook flow and of replying from the inbox), then switch the app to **Live**.

Until App Review is approved, only people with a role on the app (admins, developers, testers) can connect.
