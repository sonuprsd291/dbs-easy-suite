"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Sidebar } from "@/components/layout/sidebar";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { Bell, Bot, CalendarDays, Check, Copy, KeyRound, Mail, ShieldCheck, Smartphone } from "lucide-react";
import { InstallApps } from "@/components/account/install-apps";
import { PushCard } from "@/components/settings/push-card";
import { AccountCard, SettingRow, btn, btnPrimary, field } from "@/components/account/card";
import { AiAssistants } from "@/components/account/ai-assistants";


type Prefs = { lead: boolean; message: boolean; configured: boolean; email: string };

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={`relative inline-flex w-10 h-6 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${on ? "bg-indigo-600" : "bg-muted-foreground/30"}`}>
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${on ? "translate-x-4" : ""}`} />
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
    <AccountCard id="email-alerts" icon={Mail} title="Email alerts" description={<>Sent to <span className="text-foreground">{prefs?.email ?? "your email"}</span></>}
      status={prefs ? { on: prefs.configured && (prefs.lead || prefs.message), label: !prefs.configured ? "Email not set up" : prefs.lead || prefs.message ? "On" : "Off" } : null}>
      {!prefs ? <div className="skeleton h-14 rounded-lg" /> : (
        <>
          {!prefs.configured && (
            <p className="text-xs rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-3 py-2">
              Email isn&apos;t set up yet. {isAdmin ? <>Add SMTP details in <Link href="/settings#notifications" className="underline">Settings → Email &amp; push</Link>.</> : "Ask an admin to set it up."}
            </p>
          )}
          <SettingRow label="New leads" hint="Website forms, WhatsApp numbers and manual adds"><Switch on={prefs.lead} onChange={(v) => set("lead", v)} label="New leads" /></SettingRow>
          <SettingRow label="WhatsApp messages" hint="At most one email per chat every 5 minutes"><Switch on={prefs.message} onChange={(v) => set("message", v)} label="WhatsApp messages" /></SettingRow>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button type="button" onClick={test} disabled={testing || !prefs.configured} className={btn}>{testing ? "Sending…" : "Send test email"}</button>
            {note && <span className={`text-xs fade-in-fast ${note.type === "ok" ? "text-green-600" : "text-red-600"}`}>{note.text}</span>}
          </div>
        </>
      )}
    </AccountCard>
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
    <AccountCard id="calendar" icon={CalendarDays} title="Calendar feed" description="Your open tasks with a due date appear as all-day events in Google, Apple or Outlook Calendar.">
      {!url ? <div className="skeleton h-10 rounded-lg" /> : (
        <div className="flex gap-2">
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Calendar feed link" className={`${field} font-mono text-xs bg-muted/40`} />
          <button type="button" onClick={copy} className={`${btnPrimary} shrink-0 w-24`}>{copied ? <><Check className="w-4 h-4" /> Copied</> : <><Copy className="w-4 h-4" /> Copy</>}</button>
        </div>
      )}
      <div className="grid sm:grid-cols-3 gap-2 text-xs">
        {[["Google Calendar", "Other calendars → + → From URL, then paste."], ["Apple Calendar", "File → New Calendar Subscription."], ["Outlook", "Add calendar → Subscribe from web."]].map(([t, d]) => (
          <div key={t} className="rounded-lg bg-muted/50 px-3 py-2"><p className="font-medium">{t}</p><p className="text-muted-foreground">{d}</p></div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Calendars refresh every few hours, so new tasks can take a while to appear. Anyone with the link can see your task titles; <button type="button" onClick={renew} disabled={busy} className="underline hover:text-foreground">make a new link</button> if it leaks.</p>
    </AccountCard>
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
    <AccountCard id="two-step" icon={ShieldCheck} title="Two-step sign-in" status={enabled === null ? null : { on: enabled, label: enabled ? "On" : "Off" }}
      description="After your password, ask for a 6-digit code from an authenticator app (Google Authenticator, Authy, 1Password). Recommended for admins.">
      {enabled === null ? <div className="skeleton h-9 rounded-lg" /> : enabled ? (
        asking ? (
          <div className="flex gap-2">
            <input className={field} type="password" placeholder="Your password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus />
            <button onClick={disable} disabled={busy || !pw} className="h-10 px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium shrink-0 disabled:opacity-60">Turn off</button>
            <button onClick={() => { setAsking(false); setPw(""); }} className={`${btn} h-10 shrink-0`}>Cancel</button>
          </div>
        ) : (
          <SettingRow label="Your sign-ins are protected" hint="You'll be asked for a code on new devices."><button onClick={() => setAsking(true)} className={btn}>Turn off</button></SettingRow>
        )
      ) : setup ? (
        <div className="grid sm:grid-cols-[auto_1fr] gap-5 items-start">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="QR code for your authenticator app" width={160} height={160} className="rounded-xl border bg-white p-1.5" />
          <div className="space-y-3 min-w-0">
            <p className="text-sm"><span className="font-medium">1.</span> Scan the code with your authenticator app, or type this key:</p>
            <p className="text-xs font-mono select-all break-all rounded-lg bg-muted/50 px-3 py-2">{setup.secret}</p>
            <p className="text-sm"><span className="font-medium">2.</span> Enter the 6-digit code it shows.</p>
            <div className="flex gap-2">
              <input className={`${field} tracking-[0.3em] font-mono`} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} maxLength={7} autoFocus />
              <button onClick={enable} disabled={busy || code.replace(/\s/g, "").length < 6} className={`${btnPrimary} h-10 shrink-0`}>Turn on</button>
            </div>
          </div>
        </div>
      ) : (
        <button onClick={start} disabled={busy} className={btnPrimary}>Set up two-step sign-in</button>
      )}
      {msg && <p role="status" className="text-sm text-muted-foreground">{msg}</p>}
    </AccountCard>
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

  const [tab, setTab] = useState<TabId>("notifications");
  const [aiOn, setAiOn] = useState(false);
  useEffect(() => {
    const fromHash = () => { const h = window.location.hash.slice(1); const t = TABS.find((x) => x.id === h || x.anchors.includes(h)); if (t) setTab(t.id); };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    fetch("/api/account/tokens", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => setAiOn(!!d?.on)).catch(() => {});
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  const tabs = TABS.filter((t) => t.id !== "ai" || aiOn || isAdmin);
  const go = (id: TabId) => { setTab(id); try { history.replaceState(null, "", `#${id}`); } catch { /* ignore */ } };
  const initials = (user?.name ?? "").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <div className="page flex-1 overflow-y-auto">
        <div className="px-4 py-6 md:px-8 md:py-10 max-w-5xl mx-auto w-full">
          <header className="flex items-center gap-4 mb-8">
            <span className="w-14 h-14 rounded-2xl bg-indigo-600 text-white text-xl font-semibold grid place-items-center shrink-0" aria-hidden>{initials}</span>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight">Your account</h1>
              {user ? (
                <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
                  <span className="text-foreground font-medium">{user.name}</span><span aria-hidden>·</span><span className="break-all">{user.email}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">{user.role === "admin" ? "Admin" : "Member"}</span>
                </p>
              ) : <span className="skeleton h-4 w-56 rounded mt-1 block" />}
            </div>
          </header>

          <div className="grid md:grid-cols-[200px_1fr] gap-6 md:gap-10 items-start">
            <nav aria-label="Account sections" className="md:sticky md:top-6 -mx-4 px-4 md:mx-0 md:px-0 overflow-x-auto">
              <ul role="tablist" className="flex md:flex-col gap-1 min-w-max md:min-w-0">
                {tabs.map((t) => (
                  <li key={t.id}>
                    <button type="button" role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-3 h-9 text-sm whitespace-nowrap transition-colors ${tab === t.id ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-medium" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}>
                      <t.icon className="w-4 h-4 shrink-0" />{t.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            <div role="tabpanel" className="space-y-5 min-w-0 max-w-2xl fade-in-fast" key={tab}>
              {tab === "notifications" && <><PushCard /><EmailAlerts isAdmin={isAdmin} /></>}
              {tab === "apps" && <InstallApps />}
              {tab === "calendar" && <CalendarFeed />}
              {tab === "security" && (<>
                <AccountCard id="password" icon={KeyRound} title="Password" description="Changing it signs you out on your other devices.">
                  <form onSubmit={submit} className="space-y-3">
                    <input className={field} type="password" placeholder="Current password" aria-label="Current password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input className={field} type="password" placeholder="New password (min 8)" aria-label="New password" autoComplete="new-password" minLength={8} required value={next} onChange={(e) => setNext(e.target.value)} />
                      <input className={field} type="password" placeholder="Confirm new password" aria-label="Confirm new password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button disabled={busy} className={btnPrimary}>{busy ? "Saving…" : "Update password"}</button>
                      {msg && <p role="status" className={`text-sm ${msg.type === "ok" ? "text-green-600" : "text-red-600"}`}>{msg.text}</p>}
                    </div>
                  </form>
                </AccountCard>
                <TwoStep />
              </>)}
              {tab === "ai" && <AiAssistants />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type TabId = "notifications" | "apps" | "calendar" | "security" | "ai";
const TABS: { id: TabId; label: string; icon: typeof Bell; anchors: string[] }[] = [
  { id: "notifications", label: "Notifications", icon: Bell, anchors: ["push", "email-alerts", "alerts"] },
  { id: "apps", label: "Install apps", icon: Smartphone, anchors: ["install"] },
  { id: "calendar", label: "Calendar", icon: CalendarDays, anchors: [] },
  { id: "security", label: "Password & security", icon: ShieldCheck, anchors: ["password", "two-step"] },
  { id: "ai", label: "AI assistants", icon: Bot, anchors: [] },
];
