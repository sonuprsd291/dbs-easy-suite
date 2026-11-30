"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Sidebar } from "@/components/layout/sidebar";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { PushCard } from "@/components/settings/push-card";
import { AiAssistants } from "@/components/account/ai-assistants";

const input = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

type Prefs = { lead: boolean; message: boolean; configured: boolean; email: string };

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className="w-full flex items-center justify-between gap-4 text-left rounded-lg px-1 py-1.5 hover:bg-muted/50 transition-colors">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <span className={`relative shrink-0 w-10 h-6 rounded-full transition-colors duration-200 ${on ? "bg-indigo-600" : "bg-muted-foreground/30"}`}>
        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${on ? "translate-x-4" : ""}`} />
      </span>
    </button>
  );
}

function EmailAlerts({ isAdmin }: { isAdmin: boolean }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [testing, setTesting] = useState(false);
  const [note, setNote] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/notifications/prefs", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then(setPrefs).catch(() => {});
  }, []);

  async function set(key: "lead" | "message", value: boolean) {
    if (!prefs) return;
    setPrefs({ ...prefs, [key]: value }); // flips instantly, saves in the background
    const r = await fetch("/api/notifications/prefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: value }) });
    if (r.ok) setPrefs(await r.json()); else setPrefs({ ...prefs, [key]: !value });
  }

  async function test() {
    setTesting(true); setNote(null);
    const r = await fetch("/api/notifications/test", { method: "POST" });
    const d = await r.json().catch(() => ({}));
    setTesting(false);
    setNote(r.ok ? { type: "ok", text: `Test email sent to ${d.to}. Check your inbox (and spam).` } : { type: "err", text: d.error || "Could not send the email" });
  }

  return (
    <div className="rounded-xl border bg-card p-6 space-y-3 mb-6">
      <div id="email-alerts" className="scroll-mt-6">
        <h2 className="text-base font-semibold">Email alerts</h2>
        <p className="text-xs text-muted-foreground">Sent to {prefs?.email ?? "your email"}.</p>
      </div>
      {!prefs ? <div className="skeleton h-14 rounded-lg" /> : (
        <>
          {!prefs.configured && (
            <p className="text-xs rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-3 py-2">
              Email isn&apos;t set up yet. {isAdmin ? <>Add SMTP details in <Link href="/settings#notifications" className="underline">Core settings → Email &amp; push</Link>.</> : "Ask an admin to set it up."}
            </p>
          )}
          <Toggle on={prefs.lead} onChange={(v) => set("lead", v)} label="New leads" hint="Website forms, WhatsApp numbers and manual adds" />
          <Toggle on={prefs.message} onChange={(v) => set("message", v)} label="WhatsApp messages" hint="At most one email per chat every 5 minutes" />
          <div className="flex items-center gap-3 pt-1">
            <button type="button" onClick={test} disabled={testing || !prefs.configured}
              className="px-3 py-1.5 rounded-lg border text-sm hover:bg-muted disabled:opacity-50 transition-colors">
              {testing ? "Sending…" : "Send test email"}
            </button>
            {note && <span className={`text-xs fade-in-fast ${note.type === "ok" ? "text-green-600" : "text-red-600"}`}>{note.text}</span>}
          </div>
        </>
      )}
    </div>
  );
}

function CalendarFeed() {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/account/calendar", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setUrl(d.url)).catch(() => {});
  }, []);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select the field instead */ }
  }
  async function renew() {
    if (!confirm("Make a new link? Calendars using the old link stop updating until you re-add it.")) return;
    setBusy(true);
    const r = await fetch("/api/account/calendar", { method: "POST" });
    if (r.ok) setUrl((await r.json()).url);
    setBusy(false);
  }
  return (
    <div className="rounded-xl border bg-card p-6 space-y-3 mb-6">
      <div id="calendar" className="scroll-mt-6">
        <h2 className="text-base font-semibold">Calendar</h2>
        <p className="text-xs text-muted-foreground">Your open tasks with a due date show up as all-day events in Google, Apple or Outlook Calendar.</p>
      </div>
      {!url ? <div className="skeleton h-10 rounded-lg" /> : (
        <div className="flex gap-2">
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Calendar feed link" className={input + " font-mono text-xs"} />
          <button type="button" onClick={copy} className="px-3 rounded-lg border text-sm hover:bg-muted shrink-0">{copied ? "Copied" : "Copy"}</button>
        </div>
      )}
      <ol className="text-xs text-muted-foreground list-decimal pl-4 space-y-0.5">
        <li>Google Calendar: Other calendars → <span className="font-medium">+</span> → From URL → paste the link.</li>
        <li>Apple Calendar: File → New Calendar Subscription. Outlook: Add calendar → Subscribe from web.</li>
        <li>Google refreshes subscribed calendars every few hours, so new tasks can take a while to appear.</li>
      </ol>
      <p className="text-xs text-muted-foreground">Anyone with this link can see your task titles. <button type="button" onClick={renew} disabled={busy} className="underline hover:text-foreground">Make a new link</button> if it leaks.</p>
    </div>
  );
}

function TwoStep() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetch("/api/auth/2fa", { cache: "no-store" }).then((r) => r.json()).then((d) => setEnabled(!!d.enabled)).catch(() => setEnabled(false)); }, []);
  async function call(body: Record<string, unknown>) {
    setBusy(true); setMsg("");
    const r = await fetch("/api/auth/2fa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setBusy(false);
    if (!r?.ok) { setMsg(d?.error || "Something went wrong"); return null; }
    return d;
  }
  async function start() { const d = await call({ action: "start" }); if (d) setSetup(d); }
  async function enable() { if (await call({ action: "enable", code })) { setEnabled(true); setSetup(null); setCode(""); setMsg("Two-step sign-in is on."); } }
  async function disable() { if (await call({ action: "disable", password: pw })) { setEnabled(false); setAsking(false); setPw(""); setMsg("Two-step sign-in is off."); } }
  return (
    <div className="rounded-xl border bg-card p-6 mb-6 space-y-3">
      <div id="two-step" className="scroll-mt-6">
        <h2 className="text-base font-semibold">Two-step sign-in</h2>
        <p className="text-xs text-muted-foreground">Ask for a 6-digit code from an authenticator app (Google Authenticator, Authy, 1Password) after your password. Recommended for admins.</p>
      </div>
      {enabled === null ? <div className="skeleton h-9 rounded-lg" /> : enabled ? (
        asking ? (
          <div className="flex gap-2">
            <input className={input} type="password" placeholder="Your password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
            <button onClick={disable} disabled={busy || !pw} className="px-3 rounded-lg bg-red-600 text-white text-sm shrink-0 disabled:opacity-60">Turn off</button>
          </div>
        ) : (
          <div className="flex items-center gap-3"><span className="text-sm text-green-600">● On</span><button onClick={() => setAsking(true)} className="text-sm underline text-muted-foreground hover:text-foreground">Turn off</button></div>
        )
      ) : setup ? (
        <div className="space-y-3">
          <p className="text-sm">1. Scan this with your authenticator app (or type the key).</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="QR code for your authenticator app" width={176} height={176} className="rounded-lg border bg-white p-1" />
          <p className="text-xs text-muted-foreground break-all">Key: <span className="font-mono select-all">{setup.secret}</span></p>
          <p className="text-sm">2. Enter the 6-digit code it shows.</p>
          <div className="flex gap-2">
            <input className={input} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} maxLength={7} />
            <button onClick={enable} disabled={busy || code.replace(/\s/g, "").length < 6} className="px-3 rounded-lg bg-indigo-600 text-white text-sm shrink-0 disabled:opacity-60">Turn on</button>
          </div>
        </div>
      ) : (
        <button onClick={start} disabled={busy} className="px-4 py-2 rounded-lg border text-sm hover:bg-muted disabled:opacity-60">Set up two-step sign-in</button>
      )}
      {msg && <p role="status" className="text-sm text-muted-foreground">{msg}</p>}
    </div>
  );
}

export default function AccountPage() {
  const { user, isAdmin } = useCurrentUser();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setMsg({ type: "err", text: "New passwords don't match" });
    setBusy(true);
    const res = await fetch("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ type: "err", text: data.error || "Could not change password" });
    setCurrent(""); setNext(""); setConfirm("");
    setMsg({ type: "ok", text: "Password changed. Other devices have been signed out." });
  }

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <div className="page flex-1 overflow-y-auto">
        <div className="p-6 md:p-8 max-w-md mx-auto w-full">
          <h1 className="text-2xl font-bold mb-1">Your account</h1>
          <p className="text-muted-foreground text-sm mb-8">
            {user ? `${user.name} · ${user.email} · ${user.role === "admin" ? "Admin" : "User"}` : "…"}
          </p>
          <PushCard />
          <EmailAlerts isAdmin={isAdmin} />
          <CalendarFeed />
          <TwoStep />
          <AiAssistants />
          <form id="password" onSubmit={submit} className="scroll-mt-6 rounded-xl border bg-card p-6 space-y-4">
            <h2 className="text-base font-semibold">Change password</h2>
            <input className={input} type="password" placeholder="Current password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
            <input className={input} type="password" placeholder="New password (min 8)" autoComplete="new-password" minLength={8} required value={next} onChange={(e) => setNext(e.target.value)} />
            <input className={input} type="password" placeholder="Confirm new password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            {msg && <p className={`text-sm ${msg.type === "ok" ? "text-green-600" : "text-red-600"}`}>{msg.text}</p>}
            <button disabled={busy} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">
              {busy ? "Saving…" : "Update password"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
