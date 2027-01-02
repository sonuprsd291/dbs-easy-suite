"use client";

import { Fragment, useState } from "react";
import { BookOpen, CheckCircle2, ChevronDown, Circle, ExternalLink } from "lucide-react";

type Step = {
  title: string;
  /** Inline markup: **bold**, `code`. */
  text?: string;
  /** A value to copy. {{origin}} becomes this CRM's address. */
  copy?: string;
  link?: { href: string; label: string };
  note?: string;
};
export type Guide = { intro: string; steps: Step[]; test?: string[]; trouble?: { q: string; a: string }[] };

const G = "https://developers.facebook.com";

export const GUIDES: Record<string, Guide> = {
  whatsapp: {
    intro: "Lets the CRM send and receive WhatsApp messages. Every new person who messages you becomes a lead. Takes about 20 minutes. Menu names on Meta's side change from time to time, but the steps stay the same.",
    steps: [
      { title: "Create a Meta app", text: "Open Meta for Developers → **My Apps → Create App**. Choose the use case **Connect with customers through WhatsApp** (or app type **Business**). Link it to your Meta Business portfolio when asked.", link: { href: `${G}/apps/`, label: "Open Meta for Developers" } },
      { title: "Add your phone number", text: "In the app go to **WhatsApp → API Setup**. Meta gives you a free test number to try things out. For real customers, click **Add phone number** and verify your own business number (it can't be in use on the normal WhatsApp app)." },
      { title: "Copy the Phone Number ID", text: "On the same API Setup page, copy **Phone number ID** (not the phone number itself and not the WhatsApp Business Account ID). Paste it into **Phone Number ID** below." },
      { title: "Create a permanent access token", text: "The token shown on API Setup expires in 24 hours, so don't use it. Go to **Business Settings → Users → System users → Add** (role Admin). Click **Add assets** and give it **Full control** of your app and of your WhatsApp account. Then **Generate token**, pick your app, tick **whatsapp_business_messaging** and **whatsapp_business_management**, set expiry to **Never**. Paste it into **Access Token** below.", link: { href: "https://business.facebook.com/settings/system-users", label: "Open System users" } },
      { title: "Copy the App Secret", text: "In your app go to **App settings → Basic → App secret → Show**. Paste it into **App Secret** below. This is required: the CRM ignores webhook calls until it is saved, so strangers can't send fake messages." },
      { title: "Choose a Verify Token", text: "Make up any random string (for example `crm-verify-83hf92`) and put it in **Verify Token** below. You'll type the same string into Meta in the next step." },
      { title: "Click Save below, then add the webhook in Meta", text: "In your app go to **WhatsApp → Configuration → Webhook → Edit**. Paste the Callback URL, enter the Verify Token, then **Verify and save**." , copy: "{{origin}}/api/whatsapp/webhook" },
      { title: "Subscribe to messages", text: "Still under Configuration, find **Webhook fields**, and click **Subscribe** next to **messages**. Without this, incoming messages never reach the CRM." },
      { title: "Go live", text: "Switch the app from Development to **Live** (toggle at the top of the app page). Meta asks for a privacy policy URL and a category. Add a payment method under **WhatsApp → API Setup / Billing** if you want to message people first.", note: "Free-form replies only work within 24 hours of the customer's last message. After that, send a Meta-approved template from the chat (the template button) instead." },
    ],
    test: ["Send “hi” from your own phone to the business number. A new lead and chat should appear in WhatsApp and Pipeline within a few seconds.", "Reply from the WhatsApp tab in the CRM. It should arrive on your phone."],
    trouble: [
      { q: "Meta says “callback URL or verify token couldn't be validated”", a: "Save the Verify Token here first, then retry. The token must match exactly (no spaces). The CRM must be reachable on https." },
      { q: "Messages don't arrive", a: "Check you subscribed to **messages**, saved the **App Secret**, and that the app is **Live** (in Development mode only test numbers work). The server log prints “Webhook ignored” if the App Secret is missing." },
      { q: "Sending fails with “outside the 24-hour window”", a: "Normal. The customer must message you first, or send an approved template from the chat." },
    ],
  },

  meta_leads: {
    intro: "Brings Facebook and Instagram lead-form (Instant Form) submissions into the pipeline within seconds, with the campaign, ad set and ad attached. You can use the same Meta app as WhatsApp. Takes about 20 minutes.",
    steps: [
      { title: "Use or create your Meta app", text: "Open your app at Meta for Developers (the same app as WhatsApp is fine). If you don't have one: **Create App → Business**.", link: { href: `${G}/apps/`, label: "Open Meta for Developers" } },
      { title: "Switch the app to Live first", text: "Toggle the app from Development to **Live** (needs a privacy policy URL and a category). Do this now: the app does not show up in Leads Access (next steps) until it is Live. Also add the use case **Capture & manage ad leads** and make sure **pages_manage_metadata** is added." },
      { title: "Copy the App Secret", text: "**App settings → Basic → App secret → Show**. Paste it into **App Secret** below (required: unsigned webhook calls are ignored)." },
      { title: "Choose a Verify Token", text: "Any random string, for example `leads-verify-71ks`. Enter it in **Verify Token** below." },
      { title: "Give the CRM access to your Page's leads", text: "Business Settings → **Integrations → Leads Access** → pick your Facebook Page → **CRMs** tab → **Assign CRM** → choose your app (search by name or App ID). Without this, Meta's Testing Tool reports “CRM access has been revoked from Lead Access Manager” and no lead is delivered. Also make sure the person or System User whose token you use has access to the Page (**Accounts → Pages → Add people / Add assets**).", link: { href: "https://business.facebook.com/settings/leads-access", label: "Open Leads Access" } },
      { title: "Create an access token", text: "Business Settings → **Users → System users** → create one (Admin) → **Add assets**: your Page and your app with **Full control**. **Generate token** for your app with the permissions **leads_retrieval**, **pages_show_list**, **pages_manage_metadata**, **pages_read_engagement** and **ads_management**, expiry **Never**. Paste it into **Leads Access Token** below. If you already filled the Conversions API token and it has these permissions, you can leave this empty.", link: { href: "https://business.facebook.com/settings/system-users", label: "Open System users" } },
      { title: "Click Save below, then add the webhook", text: "In your app open **Webhooks** (add the product if you don't see it). In the dropdown choose **Page → Subscribe to this object**. Paste the Callback URL and Verify Token, then **Verify and save**.", copy: "{{origin}}/api/meta/leads/webhook" },
      { title: "Subscribe to leadgen", text: "In the Page webhook fields, click **Subscribe** next to **leadgen**." },
      { title: "Subscribe your Page to the app", text: "This one is easy to miss. Open Meta's **Graph API Explorer**, choose your app, click **Get Page Access Token** (tick **pages_manage_metadata**, **pages_show_list**, **leads_retrieval**) and pick your Page in the **User or Page** dropdown (it must say your Page name, not “User Token”, or Meta answers “User access token is not supported”). Then set the method to **POST** and send the line below (replace PAGE_ID with your Page's numeric ID). The reply should be `{\"success\": true}`; a GET on `PAGE_ID/subscribed_apps` should now list your app.", copy: "PAGE_ID/subscribed_apps?subscribed_fields=leadgen", link: { href: `${G}/tools/explorer/`, label: "Open Graph API Explorer" } },
      { title: "Real leads and Advanced access", text: "For leads from real people, `leads_retrieval` may need **Advanced access** (App Review), which in turn needs Business Verification. If test leads arrive but real ones don't, this is the usual reason." },
    ],
    test: ["Open Meta's Lead Ads Testing Tool, choose your Page and form, click **Create lead**, then **Track status**: your app's row should read Success. The lead should appear in the pipeline with source Meta within seconds. Meta allows one test lead per form, so click **Delete lead** before creating another.", "Open the lead: the notes show which form and campaign it came from."],
    trouble: [
      { q: "Verification fails", a: "Save the Verify Token here first, then retry in Meta. The URL must be https and public." },
      { q: "Test lead doesn't appear", a: "The usual causes: the Page isn't subscribed to the app (step 9), `leadgen` isn't subscribed (step 8), the App Secret isn't saved, the CRM isn't assigned under Leads Access, or the token lacks `leads_retrieval`. The server log shows “[meta leads] import failed: …” with Meta's exact message." },
      { q: "Testing Tool says “CRM access has been revoked from Lead Access Manager”", a: "Assign your app under Business Settings → Integrations → Leads Access → your Page → CRMs → Assign CRM. If the app isn't listed, switch it to Live first." },
      { q: "Can I send these leads to automations?", a: "Yes. In **Automations** choose “A new lead is created” and set the source to **Meta Ads**." },
    ],
  },

  meta: {
    intro: "Sends Lead, Qualified and Converted events from the CRM back to Meta (Conversions API), so Meta can find more people like the ones who actually buy, not just the ones who fill a form.",
    steps: [
      { title: "Open your Pixel (Dataset)", text: "Meta **Events Manager** → **Data sources** → select your Pixel (create one if you don't have it). Open its **Settings** tab.", link: { href: "https://business.facebook.com/events_manager2", label: "Open Events Manager" } },
      { title: "Copy the Pixel ID", text: "At the top of Settings. Paste it into **Pixel ID** below." },
      { title: "Generate an access token", text: "Scroll to **Conversions API → Set up manually → Generate access token**. Copy it right away (it's shown once) and paste into **Access Token** below. (You can also use a System User token with ads_management permission.)" },
      { title: "Optional: Test Event Code", text: "In the **Test events** tab copy the code (like `TEST12345`) into **Test Event Code** below. Events then show up live in that tab. Remove the code when you're done testing, otherwise events are not counted for ads." },
      { title: "Event names", text: "Leave the defaults: **QualifiedLead** is sent when a lead reaches a stage of type Qualified, and **Purchase** (with the deal value) when it reaches Won. Set a stage's type from the ⋯ menu on its column in Pipeline → Edit stage → Stage type." },
      { title: "Use them in your ads", text: "When you create a Sales or Leads campaign, choose the **QualifiedLead** or **Purchase** event as the optimisation event once Meta has seen about 50 of them." },
    ],
    test: ["Set a Test Event Code, move a lead to a Qualified stage, and look in Events Manager → Test events. The event should appear within a minute, showing “Matched” with email/phone.", "Settings → Website & tracking → Ad conversion tracking shows what was sent and any errors."],
    trouble: [
      { q: "Events show but aren't matched", a: "Leads need an email or phone. The CRM hashes them before sending. Website leads also send the Meta click ID (fbclid) when the tracking script is installed." },
    ],
  },

  google: {
    intro: "Uploads Lead, Qualified and Converted as offline conversions to Google Ads, so bidding optimises for leads that become customers. This is the longest setup. Google must approve the developer token (a few days), so start that first.",
    steps: [
      { title: "Get a Developer Token", text: "Sign in to your Google Ads **manager (MCC) account** (create a free one if needed). **Tools → Admin → API Center**. Fill in the application form and request **Basic access**. Approval can take a few days. Paste the token into **Developer Token** below.", link: { href: "https://ads.google.com/aw/apicenter", label: "Open API Center" } },
      { title: "Copy your Customer ID", text: "In Google Ads, the 10-digit number at the top right of the account that runs your ads. Type digits only (no dashes) into **Customer ID** below." },
      { title: "Turn on enhanced conversions for leads", text: "**Goals → Settings → Enhanced conversions for leads** → switch on and accept the customer data terms. This lets Google match leads by hashed email/phone when there's no click ID." },
      { title: "Create three conversion actions", text: "**Goals → Conversions → New conversion action → Import → CRM, files or other data sources → Track conversions from clicks**. Create one each named **Lead**, **Qualified** and **Converted**. For Converted, choose “use different values for each conversion”." },
      { title: "Copy the Conversion Action IDs", text: "Open each action; the number after `ctId=` in the browser's address bar is its ID. Paste into the three **Conversion Action ID** fields. Set **Converted** (or Qualified) as the **Primary** goal that bidding uses." },
      { title: "Create OAuth credentials", text: "Google Cloud Console → create a project → **APIs & Services → Library → Data Manager API → Enable**. Then **OAuth consent screen** (External; click **Publish app** so tokens don't expire after 7 days). Then **Credentials → Create credentials → OAuth client ID → Web application** with the redirect URI below. Copy the **Client ID** and **Client secret** into the fields below.", copy: "https://developers.google.com/oauthplayground", link: { href: "https://console.cloud.google.com/apis/credentials", label: "Open Google Cloud credentials" } },
      { title: "Generate the Refresh Token", text: "Open the OAuth Playground → click the ⚙ gear → tick **Use your own OAuth credentials** and paste your Client ID/Secret. In Step 1 type the scope below, click **Authorize APIs**, sign in with a Google account that can access the Ads account, then **Exchange authorization code for tokens**. Copy the **Refresh token** into **OAuth Refresh Token** below.", copy: "https://www.googleapis.com/auth/datamanager", link: { href: "https://developers.google.com/oauthplayground", label: "Open OAuth Playground" } },
      { title: "Set the currency", text: "Enter your account currency, e.g. `INR`. It's used for deal values sent to both Google and Meta." },
    ],
    test: ["Move a test lead into a Qualified stage. Under Settings → Website & tracking → Ad conversion tracking you'll see the upload result. In Google Ads, uploads can take up to 24 hours to appear under Goals → Conversions."],
    trouble: [
      { q: "DEVELOPER_TOKEN_NOT_APPROVED", a: "Your token only has test access. Wait for Basic access approval, or use a Google Ads test account meanwhile." },
      { q: "invalid_grant", a: "The refresh token expired or was revoked (common when the consent screen is still in Testing mode). Publish the consent screen and generate a new token." },
    ],
  },

  login_google: {
    intro: "Lets your team sign in with their Google account instead of a password. Nobody new can get in: the Google email has to match the email of someone already in Team. Takes about 10 minutes.",
    steps: [
      { title: "Open Google Cloud credentials", text: "Sign in to Google Cloud Console with your business Google account and create a project (or pick one you already use).", link: { href: "https://console.cloud.google.com/apis/credentials", label: "Open Google Cloud credentials" } },
      { title: "Set up the consent screen", text: "**APIs & Services → OAuth consent screen** (Google may call it **Google Auth Platform → Branding**). Choose **External**, enter your business name and support email. Only the basic **email**, **profile** and **openid** scopes are needed. Click **Publish app** so anyone on your team can sign in, not just test users." },
      { title: "Create the OAuth client", text: "**Credentials → Create credentials → OAuth client ID → Web application**. Under **Authorised redirect URIs** add the address below exactly. If your team also opens the app at another address, add that one too, ending in the same path.", copy: "{{origin}}/api/auth/google/callback" },
      { title: "Paste the keys here", text: "Copy the **Client ID** and **Client secret** into the fields below and click **Save**. The login page shows **Continue with Google** straight away." },
    ],
    test: ["Open the login page in a private window and click Continue with Google. Pick the Google account whose email matches yours in Team."],
    trouble: [
      { q: "Google says redirect_uri_mismatch", a: "The address in Authorised redirect URIs must match exactly, including https and no slash at the end. If the app runs behind a proxy, set APP_URL to its public address." },
      { q: "“No one in this workspace uses that Google account”", a: "Their Google email differs from their email in Team. Change it in Team, or have them pick the matching Google account." },
    ],
  },

  email: {
    intro: "The CRM sends its own emails through your email account: alerts to your team about new leads, and emails to leads from the lead page and from Automations. Each person chooses their alerts under Account.",
    steps: [
      { title: "Gmail or Google Workspace", text: "Turn on **2-Step Verification** for the account. Then Google Account → **Security → App passwords** → create one named “CRM” → copy the 16-letter password. Use host `smtp.gmail.com`, port `587`, username = the full email address, password = the App Password (not your normal password)." , link: { href: "https://myaccount.google.com/apppasswords", label: "Create an App Password" } },
      { title: "Other providers", text: "Microsoft 365 / Outlook: `smtp.office365.com`, port 587. Zoho: `smtp.zoho.com` (or `smtp.zoho.in` for Indian accounts), port 587. Brevo: `smtp-relay.brevo.com`, port 587 with the SMTP key from Brevo. Hostinger: `smtp.hostinger.com`, port 465." },
      { title: "Fill in the fields and Save", text: "Port 587 uses STARTTLS and 465 uses SSL; the CRM chooses automatically from the port. **From address** can be `Your Business <you@yourdomain.com>`. Leave blank to use the username." },
      { title: "Turn on your own alerts", text: "Open **Account** (bottom-left) and switch on email alerts for new leads and WhatsApp messages." },
    ],
    test: ["Open any lead that has an email address → **Email** tab → send yourself a test (add your own email to a test lead).", "Check spam the first time. Sending from the same domain as your website, with SPF and DKIM set up at your domain host, keeps messages out of spam."],
    trouble: [
      { q: "“Invalid login” or “Username and Password not accepted”", a: "For Gmail you must use an App Password. Normal passwords are rejected." },
      { q: "Connection timed out", a: "Some hosts block outgoing mail ports. Try port 465, or use a mail provider like Brevo." },
    ],
  },

  push: {
    intro: "Phone and browser pop-up notifications for new leads, assignments and due tasks. The keys are created automatically; you normally don't need to touch anything here.",
    steps: [
      { title: "Use https", text: "Push only works on a secure (https) address, which your CRM domain already is." },
      { title: "Each person enables it on each device", text: "Click **Enable notifications** in the sidebar (or More menu on phones) and choose **Allow** in the browser prompt. Do this on every phone and computer you want alerts on." },
      { title: "iPhone / iPad", text: "Needs iOS 16.4 or newer. In Safari tap **Share → Add to Home Screen**, open the CRM from that icon, then tap **Enable notifications**. It won't work from a normal Safari tab." },
      { title: "Don't change the keys", text: "Replacing the VAPID keys stops notifications on every device that already enabled them (they'd need to enable again)." },
    ],
    test: ["Add a test lead from another browser. The bell shows a badge and a pop-up appears on enabled devices."],
    trouble: [{ q: "“Enable notifications” is missing or blocked", a: "Browser settings → Site settings → Notifications → find your CRM address → Allow, then reload." }],
  },

  assignment: {
    intro: "Decides who owns each new lead automatically, so nothing sits unassigned. Rules are checked from top to bottom; the first match wins.",
    steps: [
      { title: "Pick the simplest option that works", text: "**Default for everything else** at the bottom: Off (leave unassigned), Round-robin (take turns across the people you choose) or Fixed (always one person)." },
      { title: "Add rules for special cases", text: "In **Assignment rules** add conditions such as “Source is Meta and City is Mumbai → Riya”, or “Value above ₹1,00,000 → take turns between Amit and Riya”. Use the arrows to reorder them: the first rule that matches decides." },
      { title: "Manually added leads", text: "Leads a person adds themselves go to that person by default (toggle available under Default)." },
      { title: "More control with Automations", text: "For follow-ups after assignment (create a task, send an email, re-assign idle leads) use **Automations** in the sidebar." },
    ],
    test: ["Add a test lead from the pipeline and check the Owner column in List view."],
  },
};

// ── rendering ────────────────────────────────────────────────────────────────

function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
    p.startsWith("**") ? <b key={i} className="text-foreground">{p.slice(2, -2)}</b>
      : p.startsWith("`") ? <code key={i} className="rounded bg-muted px-1 py-0.5 text-[12px] text-foreground">{p.slice(1, -1)}</code>
      : <Fragment key={i}>{p}</Fragment>);
}

function CopyBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 mt-1.5">
      <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap rounded-md border bg-background px-2 py-1 text-xs">{value}</code>
      <button type="button" onClick={() => { navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}
        className="h-7 px-2.5 rounded-md border text-xs hover:bg-muted shrink-0">{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

export function SetupGuide({ id, defaultOpen = false }: { id: string; defaultOpen?: boolean }) {
  const guide = GUIDES[id];
  const [open, setOpen] = useState(defaultOpen);
  // Rendered only after the settings have loaded in the browser, so window is available
  const [origin] = useState(() => (typeof window === "undefined" ? "" : window.location.origin));
  if (!guide) return null;
  return (
    <div className="rounded-lg border bg-muted/30">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-left">
        <BookOpen className="w-4 h-4 text-indigo-500" /> Step-by-step setup guide
        <ChevronDown className={`w-4 h-4 ml-auto text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="px-3 pb-4 space-y-4 text-sm">
          <p className="text-muted-foreground">{guide.intro}</p>
          <ol className="space-y-3">
            {guide.steps.map((s, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-0.5 w-5 h-5 shrink-0 rounded-full bg-indigo-600 text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{s.title}</div>
                  {s.text && <p className="text-muted-foreground leading-relaxed">{inline(s.text)}</p>}
                  {s.copy && <CopyBox value={s.copy.replace("{{origin}}", origin)} />}
                  {s.link && <a href={s.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 mt-1.5 text-xs text-indigo-600 dark:text-indigo-400 hover:underline">{s.link.label} <ExternalLink className="w-3 h-3" /></a>}
                  {s.note && <p className="mt-1.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 px-2 py-1.5 text-xs">{inline(s.note)}</p>}
                </div>
              </li>
            ))}
          </ol>
          {guide.test && (
            <div>
              <div className="font-medium mb-1">Test it</div>
              <ul className="list-disc pl-5 space-y-1 text-muted-foreground">{guide.test.map((t, i) => <li key={i}>{inline(t)}</li>)}</ul>
            </div>
          )}
          {guide.trouble && (
            <div>
              <div className="font-medium mb-1">If something doesn’t work</div>
              <ul className="space-y-1.5 text-muted-foreground">
                {guide.trouble.map((t, i) => <li key={i}><b className="text-foreground">{inline(t.q)}</b><br />{inline(t.a)}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── checklist ────────────────────────────────────────────────────────────────

const has = (v: Record<string, string>, ...keys: string[]) => keys.every((k) => !!v[k]);

/** Is each connection set up? Shown as a dot in the settings menu and a pill on its page. Tabs not listed have no status. */
/** What is connected, from the saved settings plus the one-click connections made through DBS Connect (`c`) */
export function connectionStatus(v: Record<string, string>, c?: { mail?: { via: string | null }; google?: unknown; signIn?: boolean; social?: boolean; linkedin?: { expired: boolean } | null } | null): Record<string, boolean> {
  return {
    notifications: has(v, "smtp.host", "smtp.user", "smtp.pass") || !!c?.mail?.via,
    // Connected with Facebook: the token and number come from DBS Connect, no app secret or verify token of their own
    whatsapp: has(v, "wa.phoneNumberId", "wa.accessToken", "wa.appSecret", "wa.verifyToken") || (v["wa.via"] === "connect" && has(v, "wa.phoneNumberId", "wa.accessToken")),
    meta: has(v, "meta.pixelId", "meta.accessToken") || (has(v, "meta.appSecret", "meta.leadVerifyToken") && (has(v, "meta.leadsToken") || has(v, "meta.accessToken"))),
    google: has(v, "google.customerId", "google.refreshToken", "google.clientId", "google.clientSecret") || has(v, "ga4.measurementId", "ga4.apiSecret") || !!c?.google,
    signin: has(v, "login.googleClientId", "login.googleClientSecret") || !!c?.signIn,
    // A Page and its token, saved by Continue with Facebook or entered by hand (the token isn't in the settings values)
    social: !!c?.social,
    // Only once LinkedIn is offered or connected: the tab is hidden otherwise
    ...(c?.linkedin !== undefined ? { linkedin: !!c.linkedin && !c.linkedin.expired } : {}),
  };
}

export function SetupChecklist({ values, status, onGo }: { values: Record<string, string>; status: Partial<Record<string, boolean>>; onGo: (tab: string) => void }) {
  const items: { label: string; hint: string; done: boolean; tab: string }[] = [
    { label: "Business name and logo", hint: "Shown on the login page, tab icon and emails", done: has(values, "brand.name"), tab: "general" },
    { label: "Email (SMTP)", hint: "Alerts and emails to leads", done: !!status.notifications, tab: "notifications" },
    { label: "WhatsApp", hint: "Send and receive messages", done: !!status.whatsapp, tab: "whatsapp" },
    { label: "Meta Instant Forms", hint: "Facebook / Instagram lead forms → pipeline", done: has(values, "meta.appSecret", "meta.leadVerifyToken") && (has(values, "meta.leadsToken") || has(values, "meta.accessToken")), tab: "meta" },
    { label: "Meta Conversions API", hint: "Send Qualified and Won back to Meta", done: has(values, "meta.pixelId", "meta.accessToken"), tab: "meta" },
    { label: "Google Ads conversions", hint: "Send Qualified and Won to Google", done: has(values, "google.customerId") && (values["google.via"] === "connect" ? (values["google.connectProducts"] || "conversions").split(",").includes("conversions") : has(values, "google.refreshToken", "google.clientId", "google.clientSecret")), tab: "google" },
    { label: "Google Analytics 4", hint: "Send new, Qualified and Won leads to GA4", done: has(values, "ga4.measurementId", "ga4.apiSecret"), tab: "google" },
    { label: "Push notifications", hint: "Created automatically; each person enables it on their device", done: has(values, "vapid.publicKey"), tab: "notifications" },
  ];
  const done = items.filter((i) => i.done).length;
  const left = items.filter((i) => !i.done);
  const [all, setAll] = useState(false);
  // What's left first; the finished ones stay a click away
  const shown = all ? [...left, ...items.filter((i) => i.done)] : left.slice(0, 4);
  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-base font-semibold">{left.length ? "Finish setting up" : "Everything is set up"}</h2>
          <p className="text-sm text-muted-foreground mt-0.5">{left.length ? "All of these are optional. Each has a step-by-step guide." : "Open any item to review or change it."}</p>
        </div>
        <p className="text-sm text-muted-foreground tabular-nums"><span className="font-semibold text-foreground">{done}</span> of {items.length} done</p>
      </div>
      <div role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done} className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      {shown.length > 0 && (
        <ul className="divide-y rounded-lg border overflow-hidden">
          {shown.map((i) => (
            <li key={i.label}>
              <button type="button" onClick={() => onGo(i.tab)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50">
                {i.done ? <CheckCircle2 aria-hidden className="w-[18px] h-[18px] text-green-600 dark:text-green-400 shrink-0" /> : <Circle aria-hidden className="w-[18px] h-[18px] text-muted-foreground/60 shrink-0" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{i.label}</span>
                  <span className="block text-xs text-muted-foreground">{i.hint}</span>
                </span>
                <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400 shrink-0">{i.done ? "Review" : "Set up"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {(all || shown.length < items.length) && <button type="button" aria-expanded={all} onClick={() => setAll((a) => !a)} className="text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:underline">{all ? "Show less" : `Show all ${items.length}`}</button>}
    </div>
  );
}
