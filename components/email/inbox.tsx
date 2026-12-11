"use client";

/** The team inbox: conversations from the connected mailboxes, assigned to people, replied to from the same mailbox. */
import { AiDraftButton } from "@/components/ui/ai-box";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft, Check, ChevronDown, Inbox as InboxIcon, Loader2, Mail, Paperclip, PenSquare, RefreshCw, RotateCcw, Search, Send, StickyNote, Trash2, UserPlus, X,
} from "lucide-react";
import { ChipRow, PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { EmailFrame } from "./editor";
import { api, Empty, Initials, Notice, fullTime, size, useEmailMeta, when, type Message, type Meta, type Thread } from "./shared";

type F = "open" | "mine" | "unassigned" | "closed" | "all";
type Detail = {
  thread: Thread; messages: Message[]; mailbox: { id: string; name: string; address: string; signature: string | null } | null;
  lead: { id: string; name: string; stage: string | null } | null; contact: { id: string; name: string; phone: string | null; company: string | null } | null; others: Thread[];
};

export function EmailInbox() {
  const { meta, reload: reloadMeta } = useEmailMeta();
  const router = useRouter();
  const sp = useSearchParams();
  const openId = sp.get("t");
  const [f, setF] = useState<F>("open");
  const [box, setBox] = useState("all");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Thread[] | null>(null);
  const [counts, setCounts] = useState<Meta["counts"] | null>(null);
  const [composing, setComposing] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback(() => {
    const p = new URLSearchParams({ f, box, ...(q.trim() ? { q: q.trim() } : {}) });
    void api<{ threads: Thread[]; counts: Meta["counts"] }>(`/api/email/threads?${p}`).then((r) => { if (r.ok) { setRows(r.data.threads); setCounts(r.data.counts); } });
  }, [f, box, q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  // New mail arrives in the background: look again every 30 seconds
  useEffect(() => { const t = setInterval(load, 30_000); return () => clearInterval(t); }, [load]);
  usePhoneAction(openId ? null : { label: "New email", icon: PenSquare, onClick: () => setComposing(true) });

  const open = (id: string | null) => router.push(id ? `/email?t=${id}` : "/email", { scroll: false });
  async function checkNow() {
    if (!meta) return;
    setChecking(true);
    const boxes = box === "all" ? meta.mailboxes : meta.mailboxes.filter((m) => m.id === box);
    const res = await Promise.all(boxes.map((m) => api<{ added: number; error: string | null }>(`/api/email/mailboxes/${m.id}/sync`, { method: "POST" })));
    setChecking(false);
    const added = res.reduce((s, r) => s + (r.data.added ?? 0), 0), err = res.find((r) => r.data.error)?.data.error;
    setMsg(err ? { ok: false, text: err } : { ok: true, text: added ? `${added} new email${added === 1 ? "" : "s"}` : "No new email" });
    load(); reloadMeta();
  }

  if (meta && !meta.mailboxes.length) {
    return (
      <div className="page flex-1 overflow-y-auto"><div className="mx-auto max-w-xl px-4 py-10">
        <Empty icon={Mail} title={meta.role === "manager" ? "Connect your first mailbox" : "No mailbox shared with you yet"}
          text={meta.role === "manager" ? "Add info@ or support@ with its email login. Mail sent to it shows up here for the team." : "Ask an Email manager to add you to a mailbox."}>
          {meta.role === "manager" && <Link href="/email/mailboxes" className="m-press inline-flex h-11 items-center gap-1.5 rounded-2xl bg-indigo-600 px-5 text-sm font-semibold text-white">Connect a mailbox</Link>}
        </Empty>
      </div></div>
    );
  }

  const list = (
    <div className={`flex min-h-0 min-w-0 flex-col border-r md:w-[380px] md:shrink-0 ${openId ? "max-md:hidden" : "flex-1 md:flex-none"}`}>
      <div className="space-y-2.5 border-b px-4 pb-3 pt-4">
        <div className="flex items-center gap-2">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight flex-1">Inbox</h1>
          <button type="button" onClick={checkNow} disabled={checking} title="Check for new email" aria-label="Check for new email" className="m-press grid size-9 place-items-center rounded-xl border hover:bg-muted disabled:opacity-60">
            <RefreshCw className={`w-4 h-4 ${checking ? "animate-spin" : ""}`} />
          </button>
          <button type="button" onClick={() => setComposing(true)} className="max-md:hidden m-press inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-sm font-semibold text-white"><PenSquare className="w-4 h-4" /> New</button>
        </div>
        <div className="flex gap-2">
          <label className="relative flex-1">
            <Search className="absolute left-3 top-1/2 w-4 h-4 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email" aria-label="Search email" className="h-10 w-full rounded-xl border bg-card pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
          </label>
          {meta && meta.mailboxes.length > 1 && (
            <select aria-label="Mailbox" value={box} onChange={(e) => setBox(e.target.value)} className="h-10 max-w-[9rem] rounded-xl border bg-card px-2 text-sm">
              <option value="all">All mailboxes</option>
              {meta.mailboxes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          )}
        </div>
        <ChipRow label="Show" value={f} onChange={setF} items={[
          { id: "open", label: "Open", count: counts?.open }, { id: "mine", label: "Mine", count: counts?.mine },
          { id: "unassigned", label: "Unassigned", count: counts?.unassigned }, { id: "closed", label: "Closed" }, { id: "all", label: "All" },
        ]} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!rows ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />)}</div>
          : !rows.length ? <p className="px-6 py-12 text-center text-sm text-muted-foreground">{q ? "Nothing matches your search." : f === "mine" ? "Nothing assigned to you." : "No conversations here."}</p>
          : (
            <ul>
              {rows.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => open(t.id)} aria-current={openId === t.id}
                    className={`flex w-full gap-3 border-b px-4 py-3 text-left hover:bg-muted/60 ${openId === t.id ? "bg-indigo-50 dark:bg-indigo-500/10" : ""}`}>
                    <Initials name={t.peerName || t.peer} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={`truncate text-[14px] ${t.unread ? "font-bold" : "font-medium"}`}>{t.peerName || t.peer}</span>
                        <span className={`ml-auto shrink-0 text-xs ${t.unread ? "font-semibold text-indigo-600" : "text-muted-foreground"}`}>{when(t.lastMessageAt)}</span>
                      </span>
                      <span className={`block truncate text-[13px] ${t.unread ? "font-semibold" : ""}`}>{t.subject}</span>
                      <span className="block truncate text-[12px] text-muted-foreground">{t.snippet}</span>
                      <span className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                        {meta && meta.mailboxes.length > 1 && <span className="truncate">{t.mailboxName}</span>}
                        <span className="ml-auto">{t.assignedTo ? meta?.users.find((u) => u.id === t.assignedTo)?.name ?? "Assigned" : <span className="text-amber-600">Unassigned</span>}</span>
                        {t.status === "closed" && <span className="rounded bg-muted px-1.5">Closed</span>}
                      </span>
                    </span>
                    {t.unread > 0 && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-indigo-600" aria-label="Unread" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {list}
      {openId ? <ThreadView key={openId} id={openId} meta={meta} onBack={() => open(null)} onChanged={() => { load(); reloadMeta(); }} setMsg={setMsg} />
        : <div className="max-md:hidden flex flex-1 items-center justify-center text-sm text-muted-foreground"><span className="text-center"><InboxIcon className="mx-auto mb-2 w-8 h-8 opacity-60" />Pick a conversation</span></div>}
      {composing && meta && <Compose meta={meta} onClose={() => setComposing(false)} onSent={(id) => { setComposing(false); load(); open(id); setMsg({ ok: true, text: "Sent" }); }} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}

function ThreadView({ id, meta, onBack, onChanged, setMsg }: { id: string; meta: Meta | null; onBack: () => void; onChanged: () => void; setMsg: (m: { ok: boolean; text: string }) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(() => {
    void api<Detail>(`/api/email/threads/${id}`).then((r) => { if (r.ok) setD(r.data); else setMissing(true); });
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { onChanged(); /* it's read now */ }, [d?.thread.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [d?.messages.length]);

  async function patch(body: Record<string, unknown>, done?: string) {
    const r = await api<{ thread: Thread }>(`/api/email/threads/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    if (done) setMsg({ ok: true, text: done });
    load(); onChanged();
  }
  async function remove() {
    if (!window.confirm("Remove this conversation from the inbox? The email stays in the mailbox itself.")) return;
    const r = await api(`/api/email/threads/${id}`, { method: "DELETE" });
    if (r.ok) { onChanged(); onBack(); }
  }

  if (missing) return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">This conversation isn&apos;t available.</div>;
  if (!d) return <div className="flex flex-1 items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  const t = d.thread;
  const people = meta?.users ?? [];
  const leadHref = `/crm/leads/new?${new URLSearchParams({ name: t.peerName || "", email: t.peer, source: "manual" })}`;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="border-b px-4 py-3 space-y-2">
        <div className="flex items-start gap-2">
          <button type="button" onClick={onBack} aria-label="Back" className="md:hidden -ml-1 grid size-9 place-items-center rounded-lg hover:bg-muted"><ArrowLeft className="w-5 h-5" /></button>
          <div className="min-w-0 flex-1">
            <h2 className="text-[17px] font-bold leading-snug [overflow-wrap:anywhere]">{t.subject}</h2>
            <p className="truncate text-sm text-muted-foreground">{t.peerName ? `${t.peerName} · ` : ""}{t.peer}{d.mailbox ? ` · to ${d.mailbox.name}` : ""}</p>
          </div>
          {meta?.role === "manager" && <button type="button" onClick={remove} title="Remove conversation" aria-label="Remove conversation" className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-red-600"><Trash2 className="w-4 h-4" /></button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">Assigned to</span>
            <select value={t.assignedTo ?? ""} onChange={(e) => void patch({ assignedTo: e.target.value || null }, e.target.value ? "Assigned" : "Unassigned")} className="h-9 appearance-none rounded-lg border bg-card pl-3 pr-8 text-sm">
              <option value="">Unassigned</option>
              {people.map((u) => <option key={u.id} value={u.id}>{u.id === meta?.me.id ? `${u.name} (me)` : u.name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 w-4 h-4 -translate-y-1/2 text-muted-foreground" />
          </label>
          {t.status === "open"
            ? <button type="button" onClick={() => void patch({ status: "closed" }, "Closed")} className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted"><Check className="w-4 h-4 text-emerald-600" /> Close</button>
            : <button type="button" onClick={() => void patch({ status: "open" }, "Reopened")} className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted"><RotateCcw className="w-4 h-4" /> Reopen</button>}
          {meta?.crm && (d.lead
            ? <Link href={`/crm/leads/${d.lead.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted">Lead: <span className="max-w-[10rem] truncate">{d.lead.name}</span>{d.lead.stage && <span className="text-muted-foreground">· {d.lead.stage}</span>}</Link>
            : <Link href={leadHref} className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted"><UserPlus className="w-4 h-4" /> Add to CRM</Link>)}
          {d.others.length > 0 && <span className="text-xs text-muted-foreground">{d.others.length} other conversation{d.others.length === 1 ? "" : "s"} with them</span>}
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto bg-muted/30 px-3 py-4 md:px-6">
        <div className="mx-auto max-w-3xl space-y-3">
          {d.messages.map((m) => <MessageCard key={m.id} m={m} users={people} />)}
          <div ref={end} />
        </div>
      </div>
      <Reply thread={t} mailbox={d.mailbox} onSent={(text) => { load(); onChanged(); setMsg({ ok: true, text }); }} setMsg={setMsg} />
    </div>
  );
}

function MessageCard({ m, users }: { m: Message; users: { id: string; name: string }[] }) {
  const [full, setFull] = useState(false);
  if (m.kind === "note") {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
        <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"><StickyNote className="w-3.5 h-3.5" /> {m.fromName} · private note · {fullTime(m.createdAt)}</p>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p>
      </div>
    );
  }
  const out = m.direction === "outbound";
  const by = out && m.sentBy ? users.find((u) => u.id === m.sentBy)?.name : null;
  // A reply's quoted history stays folded away
  const html = m.html ?? null;
  return (
    <article className={`rounded-2xl border px-4 py-3 ${out ? "border-indigo-200 bg-indigo-50/70 dark:border-indigo-500/30 dark:bg-indigo-500/10" : "bg-card"}`}>
      <header className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-semibold">{out ? by ?? m.fromName ?? m.fromAddr : m.fromName || m.fromAddr}</span>
        {!out && m.fromName && <span className="text-xs text-muted-foreground">{m.fromAddr}</span>}
        <span className="ml-auto text-xs text-muted-foreground">{fullTime(m.createdAt)}</span>
        <span className="basis-full text-xs text-muted-foreground">To {m.toAddr}{m.cc ? ` · Cc ${m.cc}` : ""}</span>
      </header>
      {html ? (full || html.length < 30000 ? <EmailFrame html={html} /> : <><EmailFrame html={html.slice(0, 30000)} /><button type="button" onClick={() => setFull(true)} className="mt-1 text-xs font-semibold text-indigo-600">Show all</button></>)
        : <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{m.text}</p>}
      {m.attachments.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {m.attachments.map((a) => (
            <li key={a.file}>
              <a href={`/api/email/files/${a.file}`} target="_blank" rel="noreferrer" className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1.5 text-xs hover:bg-muted">
                <Paperclip className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{a.name}</span><span className="shrink-0 text-muted-foreground">{size(a.size)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {m.status === "failed" && <p role="alert" className="mt-2 text-xs font-medium text-red-600">Not sent: {m.error}</p>}
    </article>
  );
}

function Reply({ thread, mailbox, onSent, setMsg }: { thread: Thread; mailbox: Detail["mailbox"]; onSent: (msg: string) => void; setMsg: (m: { ok: boolean; text: string }) => void }) {
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [text, setText] = useState("");
  const [cc, setCc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  async function send() {
    if (!text.trim() && !files.length) return;
    setBusy(true);
    const fd = new FormData();
    fd.set("text", text);
    if (mode === "note") fd.set("note", "1");
    else { fd.set("cc", cc); for (const f of files) fd.append("files", f); }
    const r = await fetch(`/api/email/threads/${thread.id}/reply`, { method: "POST", body: fd }).then(async (x) => ({ ok: x.ok, data: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, data: { error: "Network problem. Try again." } }));
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't send" }); onSent(""); return; }
    setText(""); setFiles([]); setCc(""); setShowCc(false);
    onSent(mode === "note" ? "Note added" : "Sent");
  }
  return (
    <div className="border-t bg-background px-3 py-2.5 md:px-6">
      <div className="mx-auto max-w-3xl space-y-2">
        <div className="flex items-center gap-1 text-sm">
          <button type="button" onClick={() => setMode("reply")} className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 font-medium ${mode === "reply" ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" : "text-muted-foreground hover:bg-muted"}`}><Send className="w-3.5 h-3.5" /> Reply</button>
          <button type="button" onClick={() => setMode("note")} className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 font-medium ${mode === "note" ? "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "text-muted-foreground hover:bg-muted"}`}><StickyNote className="w-3.5 h-3.5" /> Private note</button>
          {mode === "reply" && <span className="ml-auto flex min-w-0 items-center gap-1 text-xs text-muted-foreground"><span className="truncate max-sm:hidden">From {mailbox?.address} to {thread.peer}</span>{!showCc && <><span className="max-sm:hidden">·</span><button type="button" onClick={() => setShowCc(true)} className="shrink-0 font-semibold text-indigo-600">Cc</button></>}</span>}
        </div>
        {mode === "reply" && showCc && <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Cc: name@company.com, …" aria-label="Cc" className="h-9 w-full rounded-lg border bg-card px-3 text-sm" />}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} aria-label={mode === "note" ? "Private note" : "Reply"}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }}
          placeholder={mode === "note" ? "Only your team sees this" : "Write your reply… (the mailbox signature is added)"}
          className={`block w-full resize-y rounded-xl border px-3 py-2 text-[15px] outline-none focus:ring-2 ${mode === "note" ? "bg-amber-50/60 focus:ring-amber-400 dark:bg-amber-500/5" : "bg-card focus:ring-indigo-500"}`} />
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">{files.map((f, i) => <li key={i} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"><Paperclip className="w-3 h-3" />{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="w-3 h-3" /></button></li>)}</ul>
        )}
        <div className="flex items-center gap-2">
          {mode === "reply" && <>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 10)); e.target.value = ""; }} />
            <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground hover:bg-muted"><Paperclip className="w-4 h-4" /> Attach</button>
            <AiDraftButton url={`/api/ai/email-reply/${thread.id}`} hint={text} onText={setText} />
          </>}
          <button type="button" onClick={send} disabled={busy || (!text.trim() && !files.length)} className={`ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-50 ${mode === "note" ? "bg-amber-600" : "bg-indigo-600"}`}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === "note" ? <StickyNote className="w-4 h-4" /> : <Send className="w-4 h-4" />} {mode === "note" ? "Add note" : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Compose({ meta, onClose, onSent }: { meta: Meta; onClose: () => void; onSent: (threadId: string) => void }) {
  const [from, setFrom] = useState(meta.mailboxes[0]?.id ?? "");
  const [to, setTo] = useState(""), [cc, setCc] = useState(""), [subject, setSubject] = useState(""), [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const boxes = useMemo(() => meta.mailboxes, [meta.mailboxes]);
  async function send() {
    setBusy(true); setErr("");
    const fd = new FormData();
    fd.set("mailboxId", from); fd.set("to", to); fd.set("cc", cc); fd.set("subject", subject); fd.set("text", text);
    for (const f of files) fd.append("files", f);
    const r = await fetch("/api/email/compose", { method: "POST", body: fd }).then(async (x) => ({ ok: x.ok, data: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, data: { error: "Network problem. Try again." } }));
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't send"); return; }
    onSent(r.data.thread.id);
  }
  const f = "h-11 w-full rounded-xl border bg-card px-3 text-[15px] outline-none focus:ring-2 focus:ring-indigo-500";
  return (
    <PhoneSheet title="New email" onClose={onClose}>
      <div className="space-y-2.5">
        {boxes.length > 1 && <select aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} className={f}>{boxes.map((m) => <option key={m.id} value={m.id}>From {m.name} &lt;{m.address}&gt;</option>)}</select>}
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="To" aria-label="To" type="email" multiple className={f} autoFocus />
        <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Cc (optional)" aria-label="Cc" className={f} />
        <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Subject" className={f} />
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Write your email…" aria-label="Message" className="block w-full rounded-xl border bg-card px-3 py-2 text-[15px] outline-none focus:ring-2 focus:ring-indigo-500" />
        {files.length > 0 && <ul className="flex flex-wrap gap-1.5">{files.map((x, i) => <li key={i} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"><Paperclip className="w-3 h-3" />{x.name}<button type="button" aria-label={`Remove ${x.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="w-3 h-3" /></button></li>)}</ul>}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex items-center gap-2 pt-1">
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 10)); e.target.value = ""; }} />
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium"><Paperclip className="w-4 h-4" /> Attach</button>
          <button type="button" onClick={send} disabled={busy || !to.trim() || !subject.trim()} className="ml-auto inline-flex h-11 items-center gap-1.5 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send</button>
        </div>
      </div>
    </PhoneSheet>
  );
}
