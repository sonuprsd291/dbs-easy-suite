"use client";

/** Marketing lists: groups of people to send campaigns to, filled from contacts, CRM leads or a pasted/CSV list. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, Plus, Search, Trash2, Upload, UsersRound, X } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, Empty, Field, ghost, input, Notice, Page, primary, Seg, Title, useEmailMeta } from "./shared";

type List = { id: string; name: string; description: string | null; members: number; createdAt: string };
type Member = { email: string; name: string | null; contactId: string | null; createdAt: string; suppressed: string | null };

export function EmailLists() {
  const router = useRouter();
  const [rows, setRows] = useState<List[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => { void api<{ lists: List[] }>("/api/email/lists").then((r) => r.ok && setRows(r.data.lists)); }, []);
  useEffect(load, [load]);
  usePhoneAction({ label: "New list", icon: Plus, onClick: () => setAdding(true) });
  async function create() {
    const r = await api<{ list: List }>("/api/email/lists", { method: "POST", body: JSON.stringify({ name }) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    router.push(`/email/lists/${r.data.list.id}`);
  }
  return (
    <Page>
      <Title title="Lists" eyebrow="Email marketing" actions={<button type="button" onClick={() => setAdding(true)} className="max-md:hidden m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> New list</button>} />
      {!rows ? <div className="phone-card h-40 animate-pulse" /> : !rows.length ? (
        <Empty icon={UsersRound} title="No lists yet" text="Make a list of customers, leads or anyone you email, then send campaigns to it."><button type="button" onClick={() => setAdding(true)} className={primary}><Plus className="w-4 h-4" /> New list</button></Empty>
      ) : (
        <ul className="space-y-2">
          {rows.map((l) => (
            <li key={l.id}><Link href={`/email/lists/${l.id}`} className="phone-card flex items-center gap-3 p-4 hover:bg-muted/60">
              <span className="grid size-10 place-items-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"><UsersRound className="w-5 h-5" /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{l.name}</span>{l.description && <span className="block truncate text-sm text-muted-foreground">{l.description}</span>}</span>
              <span className="text-sm tabular-nums text-muted-foreground">{l.members.toLocaleString("en-IN")} people</span>
            </Link></li>
          ))}
        </ul>
      )}
      <Link href="/email/lists/unsubscribed" className="flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"><Ban className="w-4 h-4" /> Unsubscribed and bounced</Link>
      {adding && (
        <PhoneSheet title="New list" onClose={() => setAdding(false)}>
          <div className="space-y-3">
            <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Customers 2026" className={input} autoFocus /></Field>
            <button type="button" onClick={create} disabled={!name.trim()} className={`${primary} w-full`}>Create list</button>
          </div>
        </PhoneSheet>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

export function EmailListDetail({ id }: { id: string }) {
  const router = useRouter();
  const { meta } = useEmailMeta();
  const [list, setList] = useState<List | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    void api<{ list: List; members: Member[] }>(`/api/email/lists/${id}?q=${encodeURIComponent(q)}`).then((r) => { if (r.ok) { setList(r.data.list); setMembers(r.data.members); } });
  }, [id, q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  usePhoneAction({ label: "Add people", icon: Plus, onClick: () => setAdding(true) });
  async function remove(email: string) {
    await api(`/api/email/lists/${id}/members?email=${encodeURIComponent(email)}`, { method: "DELETE" });
    load();
  }
  async function del() {
    if (!list || !window.confirm(`Delete the list "${list.name}"? The people stay in your contacts.`)) return;
    await api(`/api/email/lists/${id}`, { method: "DELETE" });
    router.push("/email/lists");
  }
  return (
    <Page>
      <Title title={list?.name ?? "List"} eyebrow={list ? `${list.members.toLocaleString("en-IN")} people` : undefined} back={{ href: "/email/lists", label: "Lists" }}
        actions={<button type="button" onClick={() => setAdding(true)} className="max-md:hidden m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> Add people</button>} />
      <label className="relative block">
        <Search className="absolute left-3 top-1/2 w-4 h-4 -translate-y-1/2 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this list" aria-label="Search this list" className="h-11 w-full rounded-xl border bg-card pl-9 pr-3 text-sm" />
      </label>
      {!members ? <div className="phone-card h-40 animate-pulse" /> : !members.length ? (
        <Empty icon={UsersRound} title={q ? "No one matches" : "This list is empty"} text={q ? undefined : "Add your contacts, CRM leads, or paste a list of emails."}>{!q && <button type="button" onClick={() => setAdding(true)} className={primary}><Plus className="w-4 h-4" /> Add people</button>}</Empty>
      ) : (
        <ul className="phone-card divide-y">
          {members.map((m) => (
            <li key={m.email} className="flex items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{m.name || m.email}</span>{m.name && <span className="block truncate text-xs text-muted-foreground">{m.email}</span>}</span>
              {m.suppressed && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-300">{m.suppressed === "bounced" ? "Bounced" : "Unsubscribed"}</span>}
              <button type="button" onClick={() => remove(m.email)} aria-label={`Remove ${m.email}`} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-red-600"><X className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={del} className="flex items-center gap-1.5 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Delete list</button>
      {adding && meta && <AddPeople id={id} labels={meta.labels} stages={meta.crm ? meta.stages : null} onClose={() => setAdding(false)} onDone={(t) => { setAdding(false); load(); setMsg({ ok: true, text: t }); }} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function AddPeople({ id, labels, stages, onClose, onDone }: { id: string; labels: string[]; stages: { id: string; name: string }[] | null; onClose: () => void; onDone: (t: string) => void }) {
  const [from, setFrom] = useState<"contacts" | "leads" | "paste">("contacts");
  const [label, setLabel] = useState(""), [stage, setStage] = useState(""), [text, setText] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    const body = from === "contacts" ? { contacts: { label } } : from === "leads" ? { leads: { stageId: stage } } : { text };
    const r = await api<{ added: number; skipped: number; unreadable: number }>(`/api/email/lists/${id}/members`, { method: "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't add"); return; }
    onDone(`${r.data.added} added${r.data.skipped ? `, ${r.data.skipped} already on it or without a valid email` : ""}${r.data.unreadable ? `, ${r.data.unreadable} lines had no email` : ""}`);
  }
  async function file(f: File | undefined) { if (f) setText(await f.text()); }
  return (
    <PhoneSheet title="Add people" onClose={onClose}>
      <div className="space-y-3.5">
        <Seg label="Add from" value={from} onChange={setFrom} items={[{ id: "contacts", label: "Contacts" }, ...(stages ? [{ id: "leads" as const, label: "CRM leads" }] : []), { id: "paste", label: "Paste / CSV" }]} />
        {from === "contacts" && <Field label="Which contacts" hint="Only ones with an email are added"><select value={label} onChange={(e) => setLabel(e.target.value)} className={input}><option value="">All contacts</option>{labels.map((l) => <option key={l} value={l}>Labelled {l}</option>)}</select></Field>}
        {from === "leads" && stages && <Field label="Which leads" hint="Only ones with an email are added"><select value={stage} onChange={(e) => setStage(e.target.value)} className={input}><option value="">All leads</option>{stages.map((s) => <option key={s.id} value={s.id}>In {s.name}</option>)}</select></Field>}
        {from === "paste" && <>
          <Field label="Emails" hint="One per line. A name can go with it: Ravi Kumar, ravi@example.com"><textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={"ravi@example.com\nPriya Shah, priya@example.com"} className={`${input} h-auto py-2 font-mono text-sm`} /></Field>
          <label className={`${ghost} w-full cursor-pointer`}><Upload className="w-4 h-4" /> Choose a CSV file<input type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => void file(e.target.files?.[0])} /></label>
          <p className="text-xs text-muted-foreground">Only add people who agreed to hear from you. Everyone gets an Unsubscribe link.</p>
        </>}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button type="button" onClick={go} disabled={busy || (from === "paste" && !text.trim())} className={`${primary} w-full`}>Add to list</button>
      </div>
    </PhoneSheet>
  );
}

/** People who unsubscribed or bounced: they never get campaigns or automated emails */
export function EmailSuppression() {
  const [rows, setRows] = useState<{ email: string; reason: string; createdAt: string }[] | null>(null);
  const [add, setAdd] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => { void api<{ people: { email: string; reason: string; createdAt: string }[] }>("/api/email/suppression").then((r) => r.ok && setRows(r.data.people)); }, []);
  useEffect(load, [load]);
  async function block() {
    const r = await api("/api/email/suppression", { method: "POST", body: JSON.stringify({ email: add }) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't add" }); return; }
    setAdd(""); load();
  }
  async function allow(email: string) {
    if (!window.confirm(`Send marketing to ${email} again? Only if they asked you to.`)) return;
    await api(`/api/email/suppression?email=${encodeURIComponent(email)}`, { method: "DELETE" }); load();
  }
  const WORD: Record<string, string> = { unsubscribed: "Unsubscribed", bounced: "Bounced", complained: "Marked as spam", manual: "Added by hand" };
  return (
    <Page>
      <Title title="Do not email" eyebrow="Email marketing" back={{ href: "/email/lists", label: "Lists" }} />
      <p className="text-sm text-muted-foreground">These addresses never get campaigns or automated emails. You can still reply to them from the Inbox.</p>
      <div className="flex gap-2"><input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="name@example.com" aria-label="Email to block" className={input} /><button type="button" onClick={block} disabled={!add.trim()} className={primary}>Add</button></div>
      {!rows ? <div className="phone-card h-32 animate-pulse" /> : !rows.length ? <p className="text-sm text-muted-foreground">No one yet.</p> : (
        <ul className="phone-card divide-y">
          {rows.map((r) => (
            <li key={r.email} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{r.email}</span>
              <span className="text-xs text-muted-foreground">{WORD[r.reason] ?? r.reason}</span>
              <button type="button" onClick={() => allow(r.email)} className="text-xs font-semibold text-indigo-600">Remove</button>
            </li>
          ))}
        </ul>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
