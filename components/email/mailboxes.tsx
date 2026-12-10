"use client";

/** Connect the business's mailboxes (info@, support@…) with their email login, and choose who works in each. */
import { useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Mail, Plus, RefreshCw, Trash2 } from "lucide-react";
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
      {!meta ? <div className="phone-card h-40 animate-pulse" /> : !meta.mailboxes.length ? (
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
            </li>
          ))}
        </ul>
      )}
      {edit && meta && <MailboxForm form={edit} meta={meta} onClose={() => setEdit(null)} onSaved={(t) => { setEdit(null); reload(); setMsg({ ok: true, text: t }); }} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function MailboxForm({ form: start, meta, onClose, onSaved }: { form: Form; meta: Meta; onClose: () => void; onSaved: (t: string) => void }) {
  const [f, setF] = useState<Form>(start);
  const [preset, setPreset] = useState(start.id ? "other" : "hostinger");
  const [busy, setBusy] = useState<"" | "test" | "save" | "delete">("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [advanced, setAdvanced] = useState(!!start.id);
  const set = (p: Partial<Form>) => { setF((x) => ({ ...x, ...p })); setResult(null); };
  const pick = (id: string) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id)!;
    set({ imapHost: p.imap[0], imapPort: String(p.imap[1]), imapSecure: p.imap[2], smtpHost: p.smtp[0], smtpPort: String(p.smtp[1]), smtpSecure: p.smtp[2] });
    if (id === "other") setAdvanced(true);
  };
  const body = () => ({ ...f, username: f.username || f.address, imapPort: Number(f.imapPort), smtpPort: Number(f.smtpPort), dailyLimit: Number(f.dailyLimit), perMinute: Number(f.perMinute), imapHost: f.imapHost || null });
  async function test() {
    setBusy("test");
    const r = await api<{ ok: boolean; smtp: string | null; imap: string | null }>("/api/email/mailboxes/test", { method: "POST", body: JSON.stringify({ ...body(), id: f.id }) });
    setBusy("");
    setResult(r.ok && r.data.ok ? { ok: true, text: "Both logins work." } : { ok: false, text: r.data.error ?? r.data.smtp ?? r.data.imap ?? "Couldn't connect" });
  }
  async function save() {
    setBusy("save");
    const r = await api(f.id ? `/api/email/mailboxes/${f.id}` : "/api/email/mailboxes", { method: f.id ? "PATCH" : "POST", body: JSON.stringify(body()) });
    setBusy("");
    if (!r.ok) { setResult({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    onSaved(f.id ? "Saved" : "Mailbox connected. Mail from the last 14 days is coming in.");
  }
  async function remove() {
    if (!f.id || !window.confirm(`Disconnect ${f.address}? Its conversations leave the inbox here (the mail stays in the mailbox).`)) return;
    setBusy("delete");
    await api(`/api/email/mailboxes/${f.id}`, { method: "DELETE" });
    setBusy("");
    onSaved("Disconnected");
  }
  const p = PRESETS.find((x) => x.id === preset);
  const members = f.members;
  const staff = meta.users.filter((u) => u.role !== "manager");
  return (
    <PhoneSheet title={f.id ? `Edit ${f.name}` : "Connect a mailbox"} onClose={onClose}>
      <div className="space-y-3.5">
        {!f.id && (
          <Field label="Email provider">
            <select value={preset} onChange={(e) => pick(e.target.value)} className={input}>{PRESETS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          </Field>
        )}
        {p?.hint && !f.id && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{p.hint}</p>}
        <Field label="Email address"><input type="email" value={f.address} onChange={(e) => set({ address: e.target.value })}
          onBlur={() => { const local = f.address.split("@")[0]; if (!f.name && local) set({ name: local.charAt(0).toUpperCase() + local.slice(1) }); }} placeholder="support@yourbusiness.com" className={input} /></Field>
        <Field label={f.id ? "Password (leave blank to keep it)" : "Password or app password"}><input type="password" autoComplete="new-password" value={f.password} onChange={(e) => set({ password: e.target.value })} className={input} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name in the app"><input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Support" className={input} /></Field>
          <Field label="Sender name"><input value={f.fromName} onChange={(e) => set({ fromName: e.target.value })} placeholder="Your Business" className={input} /></Field>
        </div>
        <button type="button" onClick={() => setAdvanced(!advanced)} className="text-sm font-semibold text-indigo-600">{advanced ? "Hide server settings" : "Server settings"}</button>
        {advanced && (
          <div className="space-y-3 rounded-2xl border p-3">
            <Field label="Login username" hint="Usually the email address"><input value={f.username} onChange={(e) => set({ username: e.target.value })} placeholder={f.address || "Same as the address"} className={input} /></Field>
            <div className="grid grid-cols-[1fr_5.5rem] gap-2">
              <Field label="Incoming (IMAP) server" hint="Leave blank to only send from this mailbox"><input value={f.imapHost} onChange={(e) => set({ imapHost: e.target.value })} className={input} /></Field>
              <Field label="Port"><input inputMode="numeric" value={f.imapPort} onChange={(e) => set({ imapPort: e.target.value })} className={input} /></Field>
            </div>
            <Toggle on={f.imapSecure} onChange={(v) => set({ imapSecure: v })} label="SSL for incoming" />
            <div className="grid grid-cols-[1fr_5.5rem] gap-2">
              <Field label="Outgoing (SMTP) server"><input value={f.smtpHost} onChange={(e) => set({ smtpHost: e.target.value })} className={input} /></Field>
              <Field label="Port"><input inputMode="numeric" value={f.smtpPort} onChange={(e) => set({ smtpPort: e.target.value })} className={input} /></Field>
            </div>
            <Toggle on={f.smtpSecure} onChange={(v) => set({ smtpSecure: v })} label="SSL for outgoing" hint="On for port 465; off for 587 (it upgrades by itself)" />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Most emails a day" hint="Campaigns stop for the day here"><input inputMode="numeric" value={f.dailyLimit} onChange={(e) => set({ dailyLimit: e.target.value })} className={input} /></Field>
              <Field label="Most a minute"><input inputMode="numeric" value={f.perMinute} onChange={(e) => set({ perMinute: e.target.value })} className={input} /></Field>
            </div>
            <Toggle on={f.sync} onChange={(v) => set({ sync: v })} label="Bring new mail into the Inbox" />
          </div>
        )}
        <Field label="Signature" hint="Added under replies sent from this mailbox"><textarea value={f.signature} onChange={(e) => set({ signature: e.target.value })} rows={3} placeholder={"Regards,\nSupport team\n98xxxxxxx"} className={`${input} h-auto py-2`} /></Field>
        <div>
          <p className="mb-1.5 text-[13px] font-semibold text-muted-foreground">Who works in this mailbox</p>
          <Toggle on={members === null} onChange={(v) => set({ members: v ? null : [] })} label="Everyone with Email" hint="Email managers always see every mailbox" />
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
        {result && <p role={result.ok ? "status" : "alert"} className={`flex items-start gap-1.5 rounded-xl px-3 py-2 text-sm ${result.ok ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"}`}>{result.ok ? <CheckCircle2 className="mt-0.5 w-4 h-4 shrink-0" /> : <AlertCircle className="mt-0.5 w-4 h-4 shrink-0" />}{result.text}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={test} disabled={!!busy || !f.address} className={ghost}>{busy === "test" ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Test login</button>
          <button type="button" onClick={save} disabled={!!busy || !f.address || !f.name} className={primary}>{busy === "save" ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {f.id ? "Save" : "Connect"}</button>
        </div>
        {f.id && <button type="button" onClick={remove} disabled={!!busy} className="flex w-full items-center justify-center gap-1.5 py-2 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Disconnect mailbox</button>}
      </div>
    </PhoneSheet>
  );
}
