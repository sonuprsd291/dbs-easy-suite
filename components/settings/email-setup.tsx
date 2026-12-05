"use client";

import { useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Mail } from "lucide-react";
import { ConnectButton, Connected, disconnect, type ConnectStatus } from "./easy-connect";

type Detected = { id: string; label: string; servers: { host: string; port: number }[]; appPassword?: { why: string; url: string }; oneClick?: "microsoft" | "zoho"; note?: string };

const inp = "w-full h-10 rounded-lg border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
const step = "rounded-lg border p-4 space-y-3";

/** SMTP settings of common providers, for people who set it up by hand */
const PROVIDERS: [string, string, string, string][] = [
  ["Hostinger Email", "smtp.hostinger.com", "465", "Mailbox password"],
  ["Titan Email (Hostinger, BigRock, Namecheap…)", "smtp.titan.email", "465", "Mailbox password"],
  ["GoDaddy Workspace Email", "smtpout.secureserver.net", "465", "Mailbox password"],
  ["Zoho Mail (India)", "smtp.zoho.in", "465", "App-specific password if two-step sign-in is on"],
  ["Zoho Mail (other regions)", "smtp.zoho.com", "465", "Same"],
  ["Google Workspace / Gmail", "smtp.gmail.com", "587", "App Password (needs 2-Step Verification)"],
  ["Microsoft 365 / Outlook", "smtp.office365.com", "587", "Use Continue with Microsoft instead"],
  ["Namecheap Private Email", "mail.privateemail.com", "465", "Mailbox password"],
  ["Rediffmail Pro", "smtp.rediffmailpro.com", "587", "Mailbox password"],
  ["Yahoo Mail", "smtp.mail.yahoo.com", "465", "App Password"],
  ["IONOS", "smtp.ionos.com", "587", "Mailbox password"],
  ["cPanel hosting (Bluehost, HostGator, BigRock, most Indian hosts)", "mail.yourdomain.com", "465", "Mailbox password"],
  ["Brevo (sending only, free 300/day)", "smtp-relay.brevo.com", "587", "SMTP key; username is your Brevo SMTP login"],
  ["Amazon SES (sending only)", "email-smtp.<region>.amazonaws.com", "587", "SES SMTP credentials"],
];

/** Core settings → Email & push: every way to send email, easiest first */
export function EmailSetupCard({ s, reload }: { s: ConnectStatus; reload: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fromName, setFromName] = useState("");
  const [det, setDet] = useState<Detected | null>(null);
  const [server, setServer] = useState(false);
  const [host, setHost] = useState("");
  const [port, setPort] = useState("465");
  const [busy, setBusy] = useState<"" | "detect" | "save">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string; link?: { url: string } } | null>(null);
  const ms = s.kinds.includes("microsoft"), zo = s.kinds.includes("zoho");

  async function call(body: Record<string, unknown>) {
    const r = await fetch("/api/connect/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    return { ok: !!r?.ok, d: r ? await r.json().catch(() => ({})) : { error: "Couldn't reach the server" } };
  }
  async function detect() {
    if (!email.includes("@")) return;
    setBusy("detect"); setMsg(null);
    const { ok, d } = await call({ action: "detect", email });
    setBusy("");
    if (ok) { setDet(d); setHost(d.servers?.[0]?.host ?? ""); setPort(String(d.servers?.[0]?.port ?? 465)); } else { setDet(null); setMsg({ ok: false, text: d.error }); }
  }
  async function save() {
    setBusy("save"); setMsg(null);
    const { ok, d } = await call({ action: "save", email, password, fromName, ...(server ? { host, port } : {}) });
    setBusy("");
    if (ok) {
      setPassword("");
      setMsg({ ok: true, text: `Connected through ${d.host}:${d.port}. ${d.testedTo ? `A test email was sent to ${d.testedTo}.` : "The test email didn't go out; check the Email log below."}` });
      reload();
    } else {
      setMsg({ ok: false, text: d.error || "Couldn't connect", link: d.appPassword ? { url: d.appPassword.url } : undefined });
      if (!d.auth) setServer(true);
    }
  }

  const via = s.mail.via;
  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div className="flex items-start gap-3">
        <span className="w-9 h-9 rounded-xl bg-indigo-600 text-white grid place-items-center shrink-0"><Mail className="w-4 h-4" /></span>
        <div>
          <h2 className="text-base font-semibold">Set up email</h2>
          <p className="text-sm text-muted-foreground">The suite sends alerts, quotes and invoices from your business email. Pick the easiest way that fits your email.</p>
        </div>
      </div>

      {via === "microsoft" && s.microsoft && <Connected onDisconnect={() => disconnect("microsoft", "Outlook email", reload)}>Sending with Outlook as <b>{s.microsoft.email}</b></Connected>}
      {via === "zoho" && s.zoho && <Connected onDisconnect={() => disconnect("zoho", "Zoho Mail", reload)}>Sending with Zoho Mail as <b>{s.zoho.email}</b></Connected>}
      {via === "smtp" && <Connected>Sending through SMTP as <b>{s.mail.smtpFrom}</b></Connected>}

      {(ms || zo) && <div className={step}>
        <div>
          <h3 className="text-sm font-semibold">1. One click: Microsoft 365, Outlook or Zoho Mail</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Sign in and allow sending. No passwords or server details. Sent emails also appear in your Sent folder.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {ms && <ConnectButton kind="microsoft" label={via === "microsoft" ? "Use a different Microsoft mailbox" : "Continue with Microsoft"} />}
          {zo && <ConnectButton kind="zoho" label={via === "zoho" ? "Use a different Zoho mailbox" : "Continue with Zoho"} />}
        </div>
      </div>}

      <div className={step}>
        <div>
          <h3 className="text-sm font-semibold">{ms || zo ? "2. " : ""}Any other email: just your address and password</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Hostinger, Titan, GoDaddy, Google Workspace, Rediffmail, cPanel hosting and more. We find the right server and send you a test email.</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block space-y-1"><span className="text-xs font-medium">Business email</span>
            <input className={inp} type="email" autoComplete="off" value={email} placeholder="info@yourcompany.com"
              onChange={(e) => { setEmail(e.target.value); setDet(null); }} onBlur={detect} /></label>
          <label className="block space-y-1"><span className="text-xs font-medium">{det?.appPassword ? "App Password" : "Email password"}</span>
            <input className={inp} type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" data-bwignore value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        </div>
        {busy === "detect" && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Finding your email provider…</p>}
        {det && <div className="rounded-lg bg-muted/60 px-3 py-2.5 text-sm space-y-1.5">
          <p className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />{det.id === "other" ? "Your email is on your own hosting" : <>Found: <b>{det.label}</b></>}</p>
          {det.oneClick && s.kinds.includes(det.oneClick) && <p className="text-xs">Easier: use <b>Continue with {det.oneClick === "microsoft" ? "Microsoft" : "Zoho"}</b> above.</p>}
          {det.appPassword && <p className="text-xs">{det.appPassword.why} <a href={det.appPassword.url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline inline-flex items-center gap-0.5">Create one <ExternalLink className="w-3 h-3" /></a></p>}
          {det.note && !det.appPassword && <p className="text-xs text-muted-foreground">{det.note}</p>}
        </div>}
        <label className="block space-y-1 sm:max-w-xs"><span className="text-xs font-medium">Sender name (optional)</span>
          <input className={inp} value={fromName} onChange={(e) => setFromName(e.target.value)} placeholder="Your business name" /></label>
        <details open={server} onToggle={(e) => setServer((e.target as HTMLDetailsElement).open)} className="text-sm">
          <summary className="cursor-pointer select-none text-xs text-muted-foreground">Server not found? Enter it yourself</summary>
          <div className="grid grid-cols-[1fr_6rem] gap-3 pt-2 sm:max-w-md">
            <label className="block space-y-1"><span className="text-xs font-medium">SMTP server</span><input className={inp} value={host} onChange={(e) => setHost(e.target.value)} placeholder="smtp.yourhost.com" /></label>
            <label className="block space-y-1"><span className="text-xs font-medium">Port</span>
              <select className={inp} value={port} onChange={(e) => setPort(e.target.value)}><option value="465">465</option><option value="587">587</option><option value="2525">2525</option><option value="25">25</option></select></label>
          </div>
        </details>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={!email.includes("@") || !password || !!busy}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
            {busy === "save" && <Loader2 className="w-4 h-4 animate-spin" />} Connect and send a test email
          </button>
        </div>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-700 dark:text-green-400" : "text-red-600"}`}>
          {msg.text} {msg.link && <a href={msg.link.url} target="_blank" rel="noreferrer" className="underline">Create one</a>}</p>}
      </div>

      <details className={step}>
        <summary className="text-sm font-semibold cursor-pointer select-none">{ms || zo ? "3. " : ""}Enter SMTP details yourself</summary>
        <div className="space-y-3 pt-1 text-sm">
          <ol className="list-decimal pl-5 space-y-1 text-muted-foreground">
            <li>Find your provider below, or look up “SMTP settings” in your email host&apos;s help pages.</li>
            <li>Fill in the <b className="text-foreground">Email (SMTP)</b> box further down: host, port, username (your full email address), password, and the From address.</li>
            <li>Port <b className="text-foreground">465</b> uses SSL (switched on for you). Port <b className="text-foreground">587</b> works for most other providers.</li>
            <li>“Authentication failed” usually means the provider needs an <b className="text-foreground">App Password</b> instead of your normal password.</li>
            <li>Add your provider&apos;s <b className="text-foreground">SPF and DKIM</b> records to your domain&apos;s DNS, so emails don&apos;t land in spam.</li>
            <li>Click Save, then send a test from <b className="text-foreground">Account → Email alerts</b>, or check the Email log below.</li>
          </ol>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-muted/60 text-left"><tr><th className="px-3 py-2 font-medium">Provider</th><th className="px-3 py-2 font-medium">SMTP host</th><th className="px-3 py-2 font-medium">Port</th><th className="px-3 py-2 font-medium">Password</th></tr></thead>
              <tbody className="divide-y">
                {PROVIDERS.map(([n, h, p, w]) => <tr key={n}><td className="px-3 py-1.5">{n}</td><td className="px-3 py-1.5 font-mono">{h}</td><td className="px-3 py-1.5">{p}</td><td className="px-3 py-1.5 text-muted-foreground">{w}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </div>
  );
}
