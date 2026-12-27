"use client";

import { useEffect, useState } from "react";
import { INBOUND_FIELD_DOCS } from "@/lib/tracking";

function CodeBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked — user can select manually */
    }
  }
  return (
    <div className="rounded-lg border overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 bg-muted/60 border-b">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <button onClick={copy} className="text-xs text-indigo-600 hover:underline">{copied ? "Copied ✓" : "Copy"}</button>
      </div>
      <pre className="p-3 text-xs overflow-x-auto leading-relaxed"><code>{code}</code></pre>
    </div>
  );
}

function PluginCard({ name, version, sub, href, points, steps }: { name: string; version?: string | null; sub: string; href: string; points: string[]; steps: React.ReactNode[] }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-4 flex flex-col gap-3">
      <div>
        <div className="font-medium">{name}{version && <span className="ml-2 text-xs font-normal text-muted-foreground">v{version}</span>}</div>
        <div className="text-xs text-muted-foreground">{sub}</div>
      </div>
      <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">{points.map((p) => <li key={p}>{p}</li>)}</ul>
      <a href={href} download className="self-start px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium">Download {name} (.zip)</a>
      <ol className="list-decimal pl-5 space-y-1.5 text-muted-foreground">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
    </div>
  );
}

const TABS = [
  { id: "wordpress", label: "WordPress" },
  { id: "any", label: "Any website (no code)" },
  { id: "custom", label: "Custom website / API" },
] as const;

export function WebsiteTracking() {
  const [origin, setOrigin] = useState("https://your-crm-domain.com");
  const [key, setKey] = useState("…");
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("wordpress");
  const [showKey, setShowKey] = useState(false);
  const [easyForm, setEasyForm] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    fetch("/api/inbound-key").then((r) => r.json()).then((d) => d.key && setKey(d.key)).catch(() => {});
    fetch("/api/leads/inbound/plugin").then((r) => (r.ok ? r.json() : null)).then((d) => d?.version && setEasyForm(d.version)).catch(() => {});
  }, []);

  async function rotate() {
    if (!window.confirm("Generate a new key? Websites using the old key will stop sending leads until you update them.")) return;
    const r = await fetch("/api/inbound-key", { method: "POST" });
    const d = await r.json();
    if (d.key) setKey(d.key);
  }

  const scriptTag = `<script src="${origin}/crm-track.js" async></script>`;
  const scriptCapture = `<script src="${origin}/crm-track.js" data-capture="all" async></script>`;

  const php = `<?php
/**
 * Send Gravity Forms entries to the CRM with full ad-tracking data.
 * Paste into the "Code Snippets" plugin (or your child theme's functions.php).
 * Requires crm-track.js on the site so UTM / click IDs are in cookies.
 */
add_action('gform_after_submission', function ($entry, $form) {
    // Only send some forms? Uncomment and list their IDs:
    // if (!in_array((int) $form['id'], [1, 3], true)) return;

    $crm_url = '${origin}/api/leads/inbound';
    $crm_key = '${key}';

    $data = [
        'form_name'    => $form['title'],
        'landing_page' => $entry['source_url'],
        'client_ip'    => $entry['ip'],
        'user_agent'   => $entry['user_agent'],
        'event_id'     => 'gf_' . $entry['id'],
    ];

    foreach ($form['fields'] as $field) {
        if (in_array($field->type, ['html', 'section', 'page', 'captcha', 'honeypot'], true)) continue;
        if ($field->type === 'name') {
            $data['first_name'] = rgar($entry, $field->id . '.3');
            $data['last_name']  = rgar($entry, $field->id . '.6');
            continue;
        }
        if ($field->type === 'address') {
            $data['city']    = rgar($entry, $field->id . '.3');
            $data['state']   = rgar($entry, $field->id . '.4');
            $data['zip']     = rgar($entry, $field->id . '.5');
            $data['country'] = rgar($entry, $field->id . '.6');
            continue;
        }
        // Field key: CSS class "crm-<key>" wins, then Admin Field Label, then Field Label
        $key = $field->adminLabel ?: $field->label;
        if (preg_match('/\\bcrm-([a-z0-9_]+)/', (string) $field->cssClass, $m)) $key = $m[1];
        $value = $field->get_value_export($entry);
        if ($value !== '' && $value !== null) $data[$key] = $value;
    }

    // Tracking cookies set by crm-track.js (fills anything not in hidden fields)
    $cookie = function ($n) { return isset($_COOKIE[$n]) ? wp_unslash($_COOKIE[$n]) : ''; };
    $last = json_decode($cookie('_crm_lt'), true);
    if (is_array($last)) {
        foreach ($last as $k => $v) if ($k !== 'ts' && empty($data[$k])) $data[$k] = $v;
    }
    if ($cookie('_crm_ft')) $data['first_touch'] = $cookie('_crm_ft');
    if ($cookie('_fbc') && empty($data['fbc'])) $data['fbc'] = $cookie('_fbc');
    if ($cookie('_fbp') && empty($data['fbp'])) $data['fbp'] = $cookie('_fbp');
    if ($cookie('_ga') && empty($data['ga_client_id'])) $data['ga_client_id'] = $cookie('_ga');

    wp_remote_post($crm_url, [
        'headers'  => ['Content-Type' => 'application/json', 'X-CRM-Key' => $crm_key],
        'body'     => wp_json_encode($data),
        'timeout'  => 8,
        'blocking' => false,
    ]);
}, 10, 2);`;

  const jsApi = `// In the browser (crm-track.js loaded) — tracking data is added automatically
CRMTrack.submit({
  name: "Ravi Sharma",
  email: "ravi@example.com",
  phone: "+91 98765 43210",
  message: "Need a quote",
  form_name: "Contact page",
});

// Meta Pixel dedupe: use the same event ID in your Pixel Lead event
fbq("track", "Lead", {}, { eventID: CRMTrack.eventId() });`;

  const curl = `# From your server (keep the key secret — never put it in browser code)
curl -X POST ${origin}/api/leads/inbound \\
  -H "X-CRM-Key: ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "first_name": "Ravi", "last_name": "Sharma",
    "email": "ravi@example.com", "phone": "+919876543210",
    "city": "Delhi", "zip": "110001", "country": "IN",
    "utm_source": "google", "utm_medium": "cpc", "utm_campaign": "diwali",
    "utm_adgroup": "laptops", "utm_ad": "ad-1", "gclid": "Cj0KCQ...",
    "fbc": "fb.1.1700000000000.AbCd", "fbp": "fb.1.1700000000000.123",
    "landing_page": "https://site.com/offer", "client_ip": "203.0.113.5",
    "user_agent": "Mozilla/5.0 ...", "event_id": "lead_abc123"
  }'`;

  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div>
        <h2 className="text-base font-semibold">Website lead tracking</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Capture leads from your websites with UTM source, medium, campaign, ad group, ad, gclid / gbraid / wbraid,
          fbclid, fbc, fbp, landing page and visitor details, so Meta and Google can match every conversion.
        </p>
      </div>

      <div className="space-y-2">
        <div className="text-sm font-medium">Step 1 — Add the tracking script to every page</div>
        <p className="text-xs text-muted-foreground">
          Paste before <code>&lt;/head&gt;</code> (WordPress: use a header/footer plugin such as WPCode). It remembers
          where each visitor came from for 90 days and fills hidden form fields automatically.
        </p>
        <CodeBlock label="HTML" code={scriptTag} />
      </div>

      <div className="space-y-3">
        <div className="text-sm font-medium">Step 2 — Send leads to the CRM</div>
        <div className="flex flex-wrap gap-1 border-b">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-sm -mb-px border-b-2 ${tab === t.id ? "border-indigo-600 text-indigo-700 dark:text-indigo-300 font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "wordpress" && (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Install <b>one</b> of these. Both send every entry to the CRM with ad tracking, keep it if the CRM can&apos;t be reached, and load the
              tracking script for you, so Step 1 isn&apos;t needed on that site.
            </p>
            <div className="grid gap-3 lg:grid-cols-2">
              <PluginCard
                name="DBS Easy Form"
                version={easyForm}
                sub="Build new forms, and send entries from the form plugins you already use"
                href="/api/leads/inbound/plugin?download=1"
                points={["Form builder: steps, conditions, uploads, payments, phone verification", "Also syncs the form plugins listed below", "Updates itself from this CRM"]}
                steps={[<>Upload and activate the zip in <b>Plugins → Add New → Upload Plugin</b>.</>, <><b>DBS Easy Form → Settings</b>: paste the CRM URL and API key → Save.</>, <>Build a form, or open <b>Other form plugins</b> and turn on the forms you have.</>]}
              />
              <PluginCard
                name="CRM Lead Sync"
                sub="Only connects the form plugins you already use"
                href="/downloads/crm-lead-sync.zip"
                points={["Turn each form on with one click; fields are matched for you", "Gravity Forms uses feeds, as before", "Smaller, with no form builder"]}
                steps={[<>Upload and activate the zip in <b>Plugins → Add New → Upload Plugin</b>.</>, <><b>CRM Lead Sync → Settings</b>: paste the CRM URL and API key → Save.</>, <>Turn on your forms. For Gravity Forms: open the form → <b>Settings → CRM Lead Sync → Add New</b>.</>]}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Works with Contact Form 7, WPForms, Elementor Pro, Gravity Forms, Ninja Forms, Fluent Forms, Formidable, Forminator, Everest Forms,
              SureForms and Divi. If both are active on one site, a form turned on in both is sent once.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <CodeBlock label="CRM URL" code={origin} />
              <CodeBlock label="API key" code={key} />
            </div>
            <details>
              <summary className="cursor-pointer text-muted-foreground">Gravity Forms without a plugin: use a code snippet</summary>
              <div className="space-y-3 mt-3">
                <p className="text-muted-foreground">
                  Install the free <b>Code Snippets</b> plugin → Add New → paste this → <b>Run everywhere</b> → Save &amp; Activate. Requires the Step 1 script.
                  Don&apos;t use it together with the plugin.
                </p>
                <CodeBlock label="PHP — Gravity Forms → CRM" code={php} />
              </div>
            </details>
          </div>
        )}

        {tab === "any" && (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Works with Webflow, Wix and plain HTML forms, and with WordPress forms if you can&apos;t install a plugin. Use this version of the script
              instead of Step 1: every form submission is also sent to the CRM. Forms with a password field are skipped; add
              <code> data-crm-ignore</code> to any other form you want skipped. To send only some forms, use the Step 1 script
              and add <code>data-crm-capture</code> to those <code>&lt;form&gt;</code> tags.
            </p>
            <CodeBlock label="HTML" code={scriptCapture} />
            <p className="text-xs text-muted-foreground">
              Don&apos;t combine this with a WordPress plugin or snippet on the same form, or each lead arrives twice.
            </p>
          </div>
        )}

        {tab === "custom" && (
          <div className="space-y-3 text-sm">
            <CodeBlock label="JavaScript (browser)" code={jsApi} />
            <CodeBlock label="Server-to-server (curl)" code={curl} />
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="text-sm font-medium">API key</div>
        <p className="text-xs text-muted-foreground">
          Used by the WordPress plugins and server-to-server calls to <code>{origin}/api/leads/inbound</code>. Keep it out of browser code.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="px-3 py-1.5 rounded-lg border bg-muted/40 text-xs break-all">{showKey ? key : "•".repeat(24)}</code>
          <button onClick={() => setShowKey((s) => !s)} className="text-xs text-indigo-600 hover:underline">{showKey ? "Hide" : "Show"}</button>
          <button onClick={rotate} className="text-xs text-red-600 hover:underline">Generate new key</button>
        </div>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer font-medium">Accepted field names</summary>
        <p className="text-xs text-muted-foreground mt-2">
          Names are matched loosely (&quot;UTM Source&quot;, &quot;utm-source&quot; and &quot;utm_source&quot; all work). Anything else is saved on the lead as extra fields.
        </p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {INBOUND_FIELD_DOCS.map((g) => (
            <div key={g.group}>
              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">{g.group}</div>
              <div className="flex flex-wrap gap-1">
                {g.keys.map((k) => <code key={k} className="px-1.5 py-0.5 rounded bg-muted text-xs">{k}</code>)}
              </div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
