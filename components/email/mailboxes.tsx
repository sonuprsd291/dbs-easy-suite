"use client";

/** Connect the business's mailboxes (info@, support@…) with their email login, and choose who works in each. */
import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, CircleHelp, Copy, Loader2, Mail, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, Empty, Field, input, Notice, Page, primary, ghost, Title, Toggle, useEmailMeta, fullTime, type Mailbox, type Meta } from "./shared";

/** Server settings of the usual providers, so most people only type their address and password */
const PRESETS: { id: string; label: string; imap: [string, number, boolean]; smtp: [string, number, boolean]; hint?: string }[] = [
  { id: "hostinger", label: "Hostinger", imap: ["imap.hostinger.com", 993, true], smtp: ["smtp.hostinger.com", 465, true] },
  { id: "gmail", label: "Gmail / Google Workspace", imap: ["imap.gmail.com", 993, true], smtp: ["smtp.gmail.com", 465, true], hint: "Use an app password (Google account → Security → App passwords), not your normal password." },
  { id: "outlook", label: "Outlook / Microsoft 365", imap: ["outlook.office365.com", 993, true], smtp: ["smtp.office365.com", 587, false], hint: "Your admin may need to allow IMAP and SMTP sign-in for this mailbox." },
  { id: "zoho", label: "Zoho Mail (India)", imap: ["imap.zoho.in", 993, true], smtp: ["smtp.zoho.in", 465, true], hint: "Turn on IMAP access in Zoho Mail settings; with two-step sign-in use an app password." },
  { id: "godaddy", label: "GoDaddy (Titan)", imap: ["imap.titan.email", 993, true], smtp: ["smtp.titan.email", 465, true] },
  { id: "rediff", label: "Rediffmail Pro", imap: ["imap.rediffmailpro.com", 993, true], smtp: ["smtp.rediffmailpro.com", 465, true] },
  { id: "other", label: "Other (cPanel, own server…)", imap: ["", 993, true], smtp: ["", 465, true], hint: "Your email provider or hosting panel lists the IMAP and SMTP servers." },
];

type Form = {
  id?: string; name: string; address: string; fromName: string; username: string; password: string; imapHost: string; imapPort: string; imapSecure: boolean;
  smtpHost: string; smtpPort: string; smtpSecure: boolean; signature: string; members: string[] | null; dailyLimit: string; perMinute: string; sync: boolean;
};
const blank = (): Form => ({ name: "", address: "", fromName: "", username: "", password: "", imapHost: "imap.hostinger.com", imapPort: "993", imapSecure: true, smtpHost: "smtp.hostinger.com", smtpPort: "465", smtpSecure: true, signature: "", members: null, dailyLimit: "300", perMinute: "10", sync: true });
const fromBox = (m: Mailbox): Form => ({ id: m.id, name: m.name, address: m.address, fromName: m.fromName ?? "", username: m.username, password: "", imapHost: m.imapHost ?? "", imapPort: String(m.imapPort), imapSecure: m.imapSecure, smtpHost: m.smtpHost, smtpPort: String(m.smtpPort), smtpSecure: m.smtpSecure, signature: m.signature ?? "", members: m.members, dailyLimit: String(m.dailyLimit), perMinute: String(m.perMinute), sync: m.sync });

export function EmailMailboxes() {
  const { meta, reload } = useEmailMeta();
  const [edit, setEdit] = useState<Form | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncing, setSyncing] = useState("");
  const [linking, setLinking] = useState(false);
  const tried = useRef(false);
  /** Adds the email from Settings → Email with the same login */
  async function linkCore() {
    setLinking(true); setMsg(null);
    const r = await api<{ mailbox: Mailbox; readError: string | null }>("/api/email/mailboxes/core", { method: "POST" });
    setLinking(false);
    if (!r.ok) setMsg({ ok: false, text: `Couldn't add ${meta?.core?.address}: ${r.data.error ?? "try again"}` });
    else setMsg(r.data.readError
      ? { ok: false, text: `Added ${r.data.mailbox.address} for sending. Reading its inbox didn't work (${r.data.readError}) Edit it to set the incoming server.` }
      : { ok: true, text: `Added ${r.data.mailbox.address} from Settings → Email. New mail will show in the Inbox.` });
    reload();
  }
  const core = meta?.core ?? null;
  // The suite's email becomes the first mailbox by itself
  useEffect(() => {
    if (!meta || tried.current || meta.mailboxes.length || meta.core?.kind !== "smtp") return;
    tried.current = true;
    void linkCore();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta]);
  const connectCore = () => core && setEdit({ ...blank(), address: core.address, username: core.address, name: core.name || core.address.split("@")[0], fromName: core.name, ...(core.kind === "microsoft"
    ? { imapHost: "outlook.office365.com", imapPort: "993", imapSecure: true, smtpHost: "smtp.office365.com", smtpPort: "587", smtpSecure: false }
    : { imapHost: "imap.zoho.in", imapPort: "993", imapSecure: true, smtpHost: "smtp.zoho.in", smtpPort: "465", smtpSecure: true }) });
  usePhoneAction({ label: "Connect mailbox", icon: Plus, onClick: () => setEdit(blank()) });
  async function sync(m: Mailbox) {
    setSyncing(m.id);
    const r = await api<{ added: number; error: string | null }>(`/api/email/mailboxes/${m.id}/sync`, { method: "POST" });
    setSyncing("");
    setMsg(r.data.error ? { ok: false, text: r.data.error } : { ok: true, text: r.data.added ? `${r.data.added} new email${r.data.added === 1 ? "" : "s"}` : "Up to date" });
    reload();
  }
  return (
    <Page>
      <Title title="Mailboxes" eyebrow="Email" actions={<button type="button" onClick={() => setEdit(blank())} className="max-md:hidden m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> Connect mailbox</button>} />
      <p className="text-sm text-muted-foreground">Connect your existing business email with its login. New mail shows up in the Inbox every couple of minutes, and replies go out from the same address, so customers see your normal email.</p>
      {core && (linking ? (
        <div className="phone-card flex items-center gap-3 p-4 text-sm"><Loader2 className="w-4 h-4 animate-spin" /> Adding {core.address} from Settings → Email…</div>
      ) : (
        <div className="phone-card flex flex-wrap items-center gap-3 p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"><Mail className="w-5 h-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{core.address}</p>
            <p className="text-xs text-muted-foreground">{core.kind === "smtp" ? "Already set up in Settings → Email. Use it here with the same login." : `Set up in Settings → Email with ${core.kind === "microsoft" ? "Microsoft" : "Zoho"} sign-in, which can't read mail. Enter its password once to use it here.`}</p>
          </div>
          <button type="button" onClick={() => (core.kind === "smtp" ? void linkCore() : connectCore())} className={primary}><Plus className="w-4 h-4" /> {core.kind === "smtp" ? "Use this email" : "Connect it"}</button>
        </div>
      ))}
      {!meta ? <div className="phone-card h-40 animate-pulse" /> : !meta.mailboxes.length ? (core ? null :
        <Empty icon={Mail} title="No mailbox connected" text="Add info@, sales@ or support@ to start."><button type="button" onClick={() => setEdit(blank())} className={primary}><Plus className="w-4 h-4" /> Connect mailbox</button></Empty>
      ) : (
        <ul className="space-y-2.5">
          {meta.mailboxes.map((m) => (
            <li key={m.id} className="phone-card p-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"><Mail className="w-5 h-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{m.name}</p>
                  <p className="truncate text-sm text-muted-foreground">{m.address}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {m.members ? `${m.members.length} ${m.members.length === 1 ? "person" : "people"}` : "Everyone with Email"} · up to {m.dailyLimit} emails a day
                  </p>
                  {m.syncError ? <p className="mt-1 flex items-start gap-1 text-xs font-medium text-red-600"><AlertCircle className="mt-0.5 w-3.5 h-3.5 shrink-0" />{m.syncError}</p>
                    : m.imapHost && m.sync ? <p className="mt-1 flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />{m.lastSyncAt ? `Checked ${fullTime(m.lastSyncAt)}` : "Waiting for the first check"}</p>
                    : <p className="mt-1 text-xs text-muted-foreground">Sending only (not reading mail)</p>}
                </div>
                <div className="flex shrink-0 gap-1.5">
                  {m.imapHost && <button type="button" onClick={() => sync(m)} disabled={!!syncing} title="Check now" aria-label={`Check ${m.name} now`} className="grid size-9 place-items-center rounded-lg border hover:bg-muted"><RefreshCw className={`w-4 h-4 ${syncing === m.id ? "animate-spin" : ""}`} /></button>}
                  <button type="button" onClick={() => setEdit(fromBox(m))} className="h-9 rounded-lg border px-3 text-sm font-medium hover:bg-muted">Edit</button>
                </div>
              </div>
              <DomainCheck id={m.id} />
            </li>
          ))}
        </ul>
      )}
      {edit && meta && <MailboxForm form={edit} meta={meta} onClose={() => setEdit(null)} onSaved={(t) => { setEdit(null); reload(); setMsg({ ok: true, text: t }); }} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

type Provider = { id: string; label: string; known: boolean; appPassword: { why: string; url: string } | null; note: string | null };

function MailboxForm({ form: start, meta, onClose, onSaved }: { form: Form; meta: Meta; onClose: () => void; onSaved: (t: string) => void }) {
  const editing = !!start.id;
  const [f, setF] = useState<Form>(start);
  const [busy, setBusy] = useState<"" | "test" | "save" | "delete">("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [more, setMore] = useState(false);
  const [servers, setServers] = useState(editing);
  const [manual, setManual] = useState(editing || !!start.address);
  const [provider, setProvider] = useState<Provider | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (p: Partial<Form>) => { setF((x) => ({ ...x, ...p })); setResult(null); };
  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (p) set({ imapHost: p.imap[0], imapPort: String(p.imap[1]), imapSecure: p.imap[2], smtpHost: p.smtp[0], smtpPort: String(p.smtp[1]), smtpSecure: p.smtp[2] });
    setManual(true);
  };
  /** Shows the detected provider's servers without leaving automatic mode */
  const fill = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (p) setF((x) => ({ ...x, imapHost: p.imap[0], imapPort: String(p.imap[1]), imapSecure: p.imap[2], smtpHost: p.smtp[0], smtpPort: String(p.smtp[1]), smtpSecure: p.smtp[2] }));
  };
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.address.trim());
  async function detect() {
    const local = f.address.split("@")[0];
    if (!f.name && local) set({ name: local.charAt(0).toUpperCase() + local.slice(1) });
    if (editing || !looksLikeEmail) return;
    const r = await api<{ provider: Provider | null }>(`/api/email/mailboxes/detect?email=${encodeURIComponent(f.address.trim())}`);
    if (r.ok) setProvider(r.data.provider);
  }
  const name = f.name || (f.address.split("@")[0] || "Mailbox").replace(/^./, (c) => c.toUpperCase());
  const body = () => ({ ...f, name, username: f.username || f.address, imapPort: Number(f.imapPort), smtpPort: Number(f.smtpPort), dailyLimit: Number(f.dailyLimit), perMinute: Number(f.perMinute), imapHost: f.imapHost || null, ...(manual ? {} : { auto: true }) });
  async function test() {
    setBusy("test");
    const r = await api<{ ok: boolean; smtp: string | null; imap: string | null }>("/api/email/mailboxes/test", { method: "POST", body: JSON.stringify({ ...body(), id: f.id }) });
    setBusy("");
    setResult(r.ok && r.data.ok ? { ok: true, text: "Both logins work." } : { ok: false, text: r.data.error ?? r.data.smtp ?? r.data.imap ?? "Couldn't connect" });
  }
  async function save() {
    setBusy("save");
    const r = await api<{ error?: string; tried?: { smtpHost: string; smtpPort: number; imapHost: string } }>(f.id ? `/api/email/mailboxes/${f.id}` : "/api/email/mailboxes", { method: f.id ? "PATCH" : "POST", body: JSON.stringify(body()) });
    setBusy("");
    if (!r.ok) {
      const err = r.data.error ?? "Couldn't connect";
      setResult({ ok: false, text: err });
      // The servers were a guess and didn't answer: show them so they can be corrected
      if (r.data.tried && !/refused/.test(err)) {
        set({ smtpHost: r.data.tried.smtpHost, smtpPort: String(r.data.tried.smtpPort), smtpSecure: r.data.tried.smtpPort === 465, imapHost: r.data.tried.imapHost });
        setResult({ ok: false, text: err });
        setManual(true); setServers(true);
      }
      return;
    }
    onSaved(f.id ? "Saved" : "Mailbox connected. Mail from the last 14 days is coming in.");
  }
  async function remove() {
    if (!f.id) return;
    setBusy("delete");
    await api(`/api/email/mailboxes/${f.id}`, { method: "DELETE" });
    setBusy("");
    onSaved("Disconnected");
  }
  const members = f.members;
  const staff = meta.users.filter((u) => u.role !== "manager");
  const canSave = !busy && looksLikeEmail && (editing || !!f.password);
  return (
    <PhoneSheet title={editing ? f.name : "Connect a mailbox"} onClose={onClose}>
      <form className="space-y-4 pb-1" onSubmit={(e) => { e.preventDefault(); if (canSave) void save(); }}>
        {!editing && <p className="text-sm text-muted-foreground">Sign in with the mailbox&apos;s email and password. We find the server settings for you.</p>}
        <Field label="Email address">
          <input type="email" autoFocus={!editing} value={f.address} onChange={(e) => { set({ address: e.target.value }); setProvider(null); }} onBlur={() => void detect()}
            placeholder="support@yourbusiness.com" autoComplete="off" className={input} />
        </Field>
        {provider && !manual && (
          <div className="-mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />{provider.known ? provider.label : "Your own mail server"}</span>
            <span className="text-muted-foreground">· settings found automatically</span>
          </div>
        )}
        <Field label={editing ? "Password" : provider?.appPassword ? "App password" : "Password"} hint={editing ? "Leave blank to keep the current one" : undefined}>
          <input type="password" autoComplete="new-password" value={f.password} onChange={(e) => set({ password: e.target.value })} className={input} />
        </Field>
        {!editing && (provider?.appPassword || provider?.note) && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            {provider.appPassword ? <>{provider.appPassword.why} <a href={provider.appPassword.url} target="_blank" rel="noreferrer" className="font-semibold underline">Create one</a></> : provider.note}
          </p>
        )}

        {result && <p role={result.ok ? "status" : "alert"} className={`flex items-start gap-1.5 rounded-xl px-3 py-2 text-sm ${result.ok ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"}`}>{result.ok ? <CheckCircle2 className="mt-0.5 w-4 h-4 shrink-0" /> : <AlertCircle className="mt-0.5 w-4 h-4 shrink-0" />}{result.text}</p>}

        <div className="divide-y rounded-2xl border">
          <Section open={more || editing} onToggle={() => setMore(!more)} title="Name, signature and team" sub={`${name} · ${members === null ? "everyone with Email" : `${members.length} ${members.length === 1 ? "person" : "people"}`}`} fixed={editing}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name in the app"><input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={name} className={input} /></Field>
              <Field label="Sender name" hint="What customers see"><input value={f.fromName} onChange={(e) => set({ fromName: e.target.value })} placeholder="Your business" className={input} /></Field>
            </div>
            <Field label="Signature" hint="Added under replies from this mailbox"><textarea value={f.signature} onChange={(e) => set({ signature: e.target.value })} rows={3} placeholder={"Regards,\nSupport team"} className={`${input} h-auto py-2`} /></Field>
            <div>
              <Toggle on={members === null} onChange={(v) => set({ members: v ? null : [] })} label="Everyone with Email works here" hint="Email managers always see every mailbox" />
              {members !== null && (
                <div className="mt-2 space-y-1">
                  {!staff.length && <p className="text-xs text-muted-foreground">Give people the Email app in Settings → Team first.</p>}
                  {staff.map((u) => (
                    <label key={u.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
                      <input type="checkbox" checked={members.includes(u.id)} onChange={(e) => set({ members: e.target.checked ? [...members, u.id] : members.filter((x) => x !== u.id) })} /> {u.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </Section>
          <Section open={servers} onToggle={() => { setServers(!servers); if (!servers && !manual) fill(({ google: "gmail", microsoft: "outlook", titan: "godaddy" } as Record<string, string>)[provider?.id ?? ""] ?? provider?.id ?? ""); }} title="Server settings" sub={manual ? `${f.smtpHost || "—"} · ${f.imapHost || "sending only"}` : "Found automatically from the address"}>
            {!editing && (
              <Field label="Fill in for">
                <select defaultValue="" onChange={(e) => e.target.value && pick(e.target.value)} className={input}>
                  <option value="">Choose a provider…</option>
                  {PRESETS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
              </Field>
            )}
            <Field label="Login username" hint="Usually the email address"><input value={f.username} onChange={(e) => { set({ username: e.target.value }); setManual(true); }} placeholder={f.address || "Same as the address"} className={input} /></Field>
            <div className="grid grid-cols-[1fr_5.5rem] gap-2">
              <Field label="Incoming (IMAP) server" hint="Blank = send only"><input value={f.imapHost} onChange={(e) => { set({ imapHost: e.target.value }); setManual(true); }} className={input} /></Field>
              <Field label="Port"><input inputMode="numeric" value={f.imapPort} onChange={(e) => { set({ imapPort: e.target.value }); setManual(true); }} className={input} /></Field>
            </div>
            <div className="grid grid-cols-[1fr_5.5rem] gap-2">
              <Field label="Outgoing (SMTP) server"><input value={f.smtpHost} onChange={(e) => { set({ smtpHost: e.target.value }); setManual(true); }} className={input} /></Field>
              <Field label="Port"><input inputMode="numeric" value={f.smtpPort} onChange={(e) => { const v = e.target.value; set({ smtpPort: v, smtpSecure: v === "465" ? true : v === "587" ? false : f.smtpSecure }); setManual(true); }} className={input} /></Field>
            </div>
            <div className="grid gap-1 sm:grid-cols-2">
              <Toggle on={f.imapSecure} onChange={(v) => { set({ imapSecure: v }); setManual(true); }} label="SSL incoming" />
              <Toggle on={f.smtpSecure} onChange={(v) => { set({ smtpSecure: v }); setManual(true); }} label="SSL outgoing" hint="465 on · 587 off" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Emails a day" hint="Campaigns pause here"><input inputMode="numeric" value={f.dailyLimit} onChange={(e) => set({ dailyLimit: e.target.value })} className={input} /></Field>
              <Field label="Per minute"><input inputMode="numeric" value={f.perMinute} onChange={(e) => set({ perMinute: e.target.value })} className={input} /></Field>
            </div>
            <Toggle on={f.sync} onChange={(v) => set({ sync: v })} label="Bring new mail into the Inbox" />
          </Section>
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {editing && <button type="button" onClick={test} disabled={!!busy} className={`${ghost} sm:w-auto sm:px-5`}>{busy === "test" && <Loader2 className="w-4 h-4 animate-spin" />} Test login</button>}
          <button type="submit" disabled={!canSave} className={`${primary} sm:w-auto sm:min-w-40 sm:px-6`}>{busy === "save" && <Loader2 className="w-4 h-4 animate-spin" />} {editing ? "Save" : busy === "save" ? "Connecting…" : "Connect"}</button>
        </div>
        {editing && (confirmDel ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">
            <span className="flex-1">Disconnect {f.address}? Its conversations leave the inbox here; the mail stays in the mailbox.</span>
            <button type="button" onClick={() => setConfirmDel(false)} className="h-9 rounded-lg px-3 font-medium hover:bg-red-100 dark:hover:bg-red-500/20">Cancel</button>
            <button type="button" onClick={remove} disabled={!!busy} className="h-9 rounded-lg bg-red-600 px-3 font-semibold text-white">{busy === "delete" ? "Disconnecting…" : "Disconnect"}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDel(true)} className="flex w-full items-center justify-center gap-1.5 py-1 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Disconnect mailbox</button>
        ))}
      </form>
    </PhoneSheet>
  );
}

function Section({ open, onToggle, title, sub, fixed, children }: { open: boolean; onToggle: () => void; title: string; sub: string; fixed?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <button type="button" onClick={fixed ? undefined : onToggle} aria-expanded={open} className={`flex w-full items-center gap-3 px-4 py-3 text-left ${fixed ? "cursor-default" : "hover:bg-muted/50"}`}>
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{title}</span>{!open && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}</span>
        {!fixed && <ChevronDown className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />}
      </button>
      {open && <div className="space-y-3 px-4 pb-4">{children}</div>}
    </div>
  );
}

type Check = { id: string; label: string; state: "good" | "warn" | "bad" | "unknown"; text: string; fix?: { host: string; value: string } };
/** Do inboxes trust this address? Its domain's SPF, DKIM and DMARC records, with what to add */
function DomainCheck({ id }: { id: string }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [copied, setCopied] = useState("");
  const [r, setR] = useState<{ domain: string; checks: Check[] } | null>(null);
  async function run() {
    setBusy(true); setErr("");
    const x = await api<{ domain: string; checks: Check[] }>(`/api/email/mailboxes/${id}/health`);
    setBusy(false);
    if (x.ok) setR(x.data); else setErr(x.data.error ?? "Couldn't check");
  }
  const icon = { good: <CheckCircle2 className="w-4 h-4 text-emerald-600" />, warn: <AlertCircle className="w-4 h-4 text-amber-600" />, bad: <AlertCircle className="w-4 h-4 text-red-600" />, unknown: <CircleHelp className="w-4 h-4 text-muted-foreground" /> };
  return (
    <div className="mt-3 border-t pt-3">
      <button type="button" onClick={run} disabled={busy} className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} {r ? "Check again" : "Will my emails reach the inbox? Check the domain"}</button>
      {err && <p role="alert" className="mt-1 text-sm text-red-600">{err}</p>}
      {r && (
        <ul className="mt-2 space-y-2.5" aria-label={`Checks for ${r.domain}`}>
          {r.checks.map((c) => (
            <li key={c.id} className="flex gap-2 text-sm">
              <span className="mt-0.5 shrink-0">{icon[c.state]}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{c.label}</p>
                <p className="text-muted-foreground">{c.text}</p>
                {c.fix && (
                  <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-muted px-2.5 py-1.5 text-xs">
                    <span className="min-w-0 flex-1 break-all">Add a TXT record named <b>{c.fix.host}</b> with <code>{c.fix.value}</code></span>
                    <button type="button" onClick={() => { void navigator.clipboard?.writeText(c.fix!.value); setCopied(c.id); }} aria-label={`Copy the ${c.id.toUpperCase()} value`} className="shrink-0 font-semibold text-indigo-600">{copied === c.id ? "Copied" : <Copy className="w-3.5 h-3.5" />}</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {r?.checks.some((c) => c.fix) && <p className="mt-2 text-xs text-muted-foreground">Add these where you manage {r.domain} (your domain or hosting company&apos;s DNS settings). Changes can take a few hours to show here.</p>}
    </div>
  );
}
