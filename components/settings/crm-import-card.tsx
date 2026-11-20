"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Loader2, Upload } from "lucide-react";
import type { ImportResult, Inspection } from "@/lib/crm-import";

const box = "rounded-xl border bg-card p-4 md:p-5 space-y-3";
const btn = "inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50";

/** Core settings → Data → Move from DBS CRM. */
export function CrmImportCard() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [found, setFound] = useState<Inspection | null>(null);
  const [done, setDone] = useState<(ImportResult & { backup: string }) | null>(null);
  const [sure, setSure] = useState(false);
  const here = typeof window !== "undefined" ? window.location.origin : "";

  async function upload(f: File | undefined) {
    if (!f) return;
    setBusy(true); setErr(""); setFound(null); setDone(null); setSure(false);
    const fd = new FormData(); fd.append("backup", f);
    const r = await fetch("/api/system/crm-import", { method: "POST", body: fd }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setErr(j.error ?? "Couldn't read that file"); return; }
    setFound(j as Inspection);
  }
  async function run() {
    if (!found) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/system/crm-import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "import", file: found.file }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setErr(j.error ?? "The import failed. Nothing was changed."); return; }
    setDone(j); setFound(null);
  }

  return (
    <div className="space-y-4">
      <section className={box}>
        <div>
          <h2 className="font-semibold">1. Upload the CRM backup</h2>
          <p className="text-sm text-muted-foreground">Brings your team, pipeline, leads with their notes, activity and follow-ups, contacts, companies, templates, automations, WhatsApp chats and connection settings (WhatsApp, Meta, Google Ads, email) into this suite. It adds to what&apos;s here and never deletes; running it again won&apos;t make copies.</p>
        </div>
        <ol className="list-decimal pl-5 text-sm space-y-1 marker:text-muted-foreground">
          <li>In your CRM, open <b>Settings → Data &amp; logs → Backups</b>, press <b>Back up now</b>, then download the newest backup (a <code className="text-xs">.db</code> file).</li>
          <li>Upload it here. You&apos;ll see what it holds before anything changes.</li>
        </ol>
        <label className={`${btn} cursor-pointer w-fit ${busy ? "opacity-50 pointer-events-none" : ""}`}>
          {busy && !found ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Upload CRM backup
          <input type="file" accept=".db,.sqlite,application/octet-stream" className="hidden" aria-label="CRM backup file" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {err && <p role="alert" className="text-sm text-red-600 flex gap-1.5"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}
      </section>

      {found && (
        <section className={box}>
          <h2 className="font-semibold">In this backup</h2>
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-sm">
            {found.tables.filter((t) => t.total).map((t) => <li key={t.table} className="rounded-lg border px-3 py-2 flex justify-between gap-2"><span>{t.label}</span><span className="tabular-nums font-medium">{t.total.toLocaleString("en-IN")}</span></li>)}
          </ul>
          {found.users.length > 0 && <div className="text-sm space-y-1">
            <p className="font-medium">Team</p>
            <ul className="space-y-0.5">{found.users.map((u) => <li key={u.email} className="flex flex-wrap gap-x-2"><span>{u.name}</span><span className="text-muted-foreground">{u.email} · {u.role}</span>
              <span className={`text-xs ${u.exists ? "text-muted-foreground" : "text-indigo-600"}`}>{u.exists ? "already here, their leads will be theirs" : "will be added (same password)"}</span></li>)}</ul>
          </div>}
          {found.settings.length > 0 && <div className="text-sm space-y-1">
            <p className="font-medium">Connection and CRM settings</p>
            <p className="text-xs text-muted-foreground">{found.settings.filter((s) => s.willChange).length} of {found.settings.length} will replace what&apos;s set here. Invoicing, Accounts and Projects settings here are kept.</p>
            <ul className="text-xs text-muted-foreground columns-1 sm:columns-2">{found.settings.filter((s) => s.willChange).map((s) => <li key={s.key}>{s.label}</li>)}</ul>
          </div>}
          {found.attachments.total > 0 && <p className="text-xs text-muted-foreground">{found.attachments.total} lead attachments are listed; the files themselves are copied with the server steps below.</p>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            <span>Import this into the suite. A backup of the suite is made first.</span></label>
          <button className={btn} disabled={!sure || busy} onClick={run}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Import</button>
        </section>
      )}

      {done && (
        <section className={box}>
          <h2 className="font-semibold flex items-center gap-1.5"><CheckCircle2 className="w-5 h-5 text-green-600" /> Moved over</h2>
          <ul className="grid sm:grid-cols-2 gap-1 text-sm">{done.tables.map((t) => (
            <li key={t.table} className="flex justify-between gap-2 border-b py-1"><span>{t.label}</span>
              <span className="tabular-nums text-muted-foreground">{t.added} added{t.matched ? ` · ${t.matched} already here` : ""}{t.skipped ? ` · ${t.skipped} skipped` : ""}</span></li>))}
            <li className="flex justify-between gap-2 border-b py-1"><span>Settings</span><span className="tabular-nums text-muted-foreground">{done.settings} copied</span></li>
          </ul>
          {done.warnings.map((w) => <p key={w} className="text-sm text-amber-700 dark:text-amber-400 flex gap-1.5"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{w}</p>)}
          <p className="text-xs text-muted-foreground">The suite was backed up first as {done.backup} (Data &amp; logs → Backups).</p>
        </section>
      )}

      <section className={box}>
        <h2 className="font-semibold">2. On the server: attachment files and .env keys</h2>
        <p className="text-sm text-muted-foreground">Lead attachments are files next to the CRM database, and some connection keys may be in the CRM&apos;s <code className="text-xs">.env</code> instead of its settings. Run these on the server (srv1831034) as root:</p>
        <ul className="space-y-3 text-sm">
          <Hook what="Copy lead attachments (keeps any already here)" url={ATTACH_CMD} block />
          <Hook what="Copy WhatsApp, Meta, Google Ads and email keys from the CRM's .env (only ones not already set), then restart" url={ENV_CMD} block />
        </ul>
        <p className="text-xs text-muted-foreground">If the first command says a volume doesn&apos;t exist, run <code>docker volume ls | grep crm-data</code> and use the two names it shows.</p>
      </section>

      <section className={box}>
        <h2 className="font-semibold">3. Switch the connections to this address</h2>
        <p className="text-sm text-muted-foreground">Leads and messages keep arriving at the CRM until these point here.</p>
        <ul className="space-y-2 text-sm">
          <Hook what="WhatsApp: Meta app → WhatsApp → Configuration → Callback URL (same verify token)" url={`${here}/api/whatsapp/webhook`} />
          <Hook what="Meta lead ads: Meta app → Webhooks → Page → leadgen callback URL" url={`${here}/api/meta/leads/webhook`} />
          <Hook what="Website forms and Zapier/Pabbly: the address they post leads to" url={`${here}/api/leads/inbound`} />
        </ul>
        <p className="text-xs text-muted-foreground">Once these point here and you&apos;ve checked a test lead arrives, turn the old CRM off so nothing is handled twice.</p>
      </section>
    </div>
  );
}

const ATTACH_CMD = "docker run --rm -v smb-crm_crm-data:/from:ro -v dbs-suite_crm-data:/to alpine sh -c 'mkdir -p /to/uploads && cp -an /from/uploads/. /to/uploads/ 2>/dev/null; chown -R 1000:1000 /to/uploads; echo files: $(ls /to/uploads | wc -l)'";
const ENV_CMD = "cd /opt/dbs-suite && touch .env && grep -E '^(WA_|META_|GOOGLE_ADS_|SMTP_|MAIL_)[A-Z_]*=.+' /opt/smb-crm/.env | while IFS= read -r l; do grep -q \"^${l%%=*}=\" .env || echo \"$l\" >> .env; done; docker compose up -d";

function Hook({ what, url, block }: { what: string; url: string; block?: boolean }) {
  const [ok, setOk] = useState(false);
  return (
    <li className="space-y-1">
      <span className="block">{what}</span>
      <span className="flex items-center gap-2 min-w-0">
        <code className={`min-w-0 flex-1 rounded bg-muted px-2 py-1 text-xs ${block ? "whitespace-pre-wrap break-all" : "truncate"}`}>{url}</code>
        <button type="button" className="shrink-0 inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted" onClick={() => navigator.clipboard?.writeText(url).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }).catch(() => {})}>
          <Copy className="w-3 h-3" />{ok ? "Copied" : "Copy"}</button>
      </span>
    </li>
  );
}
