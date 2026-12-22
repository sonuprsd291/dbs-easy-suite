"use client";

/** The team inbox: conversations from the connected mailboxes, assigned to people, replied to from the same mailbox. */
import { AiDraftButton } from "@/components/ui/ai-box";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle, ArrowLeft, Check, CheckCheck, ChevronDown, Clock, Inbox as InboxIcon, Loader2, Lock, Mail, MessageCircle, Paperclip, PenSquare, RefreshCw, RotateCcw, Rows3, Search, Type, Send, StickyNote, Trash2, UserPlus, X,
} from "lucide-react";
import { ChipRow, PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { clockTime, dayKey, dayLabel } from "@/components/inbox/chat-utils";
import { htmlPlainText, simpleHtmlText, trimQuotedHtml, trimQuotedText } from "@/lib/email-trim";
import { htmlHasContent, plainToHtml } from "@/lib/email-html";
import { EmailEditor, EmailFrame } from "./editor";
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

type View = "chat" | "classic";
const VIEW_KEY = "email.view";
/** Chat bubbles or classic email cards; remembered in this browser. */
/** A small choice remembered in this browser (and kept in step across open tabs). */
function usePref<T extends string>(key: string, values: readonly T[], fallback: T): [T, (v: T) => void] {
  const subscribe = useCallback((cb: () => void) => { window.addEventListener("storage", cb); window.addEventListener(key, cb); return () => { window.removeEventListener("storage", cb); window.removeEventListener(key, cb); }; }, [key]);
  const read = () => { try { const v = localStorage.getItem(key) as T | null; return v && values.includes(v) ? v : fallback; } catch { return fallback; } };
  const value = useSyncExternalStore(subscribe, read, () => fallback);
  return [value, (v) => { try { localStorage.setItem(key, v); } catch { /* private mode */ } window.dispatchEvent(new Event(key)); }];
}
const useView = () => usePref<View>(VIEW_KEY, ["chat", "classic"], "chat");

function ViewSwitch({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <div role="radiogroup" aria-label="View" className="inline-flex shrink-0 rounded-full border bg-background p-0.5">
      {([["chat", "Chat", MessageCircle], ["classic", "Classic", Rows3]] as const).map(([k, label, Icon]) => (
        <button key={k} type="button" role="radio" aria-checked={view === k} onClick={() => onChange(k)} title={k === "chat" ? "Messaging view" : "Classic email view"}
          className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium ${view === k ? "bg-indigo-600 text-white" : "text-muted-foreground hover:text-foreground"}`}>
          <Icon className="w-3.5 h-3.5" /><span className="max-sm:sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}

function ThreadView({ id, meta, onBack, onChanged, setMsg }: { id: string; meta: Meta | null; onBack: () => void; onChanged: () => void; setMsg: (m: { ok: boolean; text: string }) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [view, setView] = useView();
  const chat = view === "chat";
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(() => {
    void api<Detail>(`/api/email/threads/${id}`).then((r) => { if (r.ok) setD(r.data); else setMissing(true); });
  }, [id]);
  useEffect(() => { load(); }, [load]);
  // Look again now and then: new replies and read receipts
  useEffect(() => { const i = setInterval(load, 30_000); return () => clearInterval(i); }, [load]);
  useEffect(() => { onChanged(); /* it's read now */ }, [d?.thread.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Stay at the newest message while emails finish loading, until the reader scrolls up
  const body = useRef<HTMLDivElement>(null), stick = useRef(true);
  useEffect(() => { stick.current = true; end.current?.scrollIntoView({ block: "end" }); }, [d?.messages.length]);
  useEffect(() => {
    const el = body.current; if (!el) return;
    const ro = new ResizeObserver(() => { if (stick.current) end.current?.scrollIntoView({ block: "end" }); });
    ro.observe(el); return () => ro.disconnect();
  }, [d !== null, view]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const name = t.peerName || t.peer;
  // Group messages by day, and run consecutive ones from the same side together like a chat
  const items: ({ kind: "day"; key: string; label: string } | { kind: "msg"; m: Message; first: boolean; last: boolean })[] = [];
  let lastDay = "", lastSide = "";
  d.messages.forEach((m, i) => {
    const k = dayKey(m.createdAt);
    if (k !== lastDay) { items.push({ kind: "day", key: k, label: dayLabel(m.createdAt) }); lastDay = k; lastSide = ""; }
    const side = m.kind === "note" ? "note" : m.direction === "outbound" ? `out:${m.sentBy ?? ""}` : `in:${m.fromAddr}`;
    const next = d.messages[i + 1];
    const nextSide = !next ? "" : next.kind === "note" ? "note" : next.direction === "outbound" ? `out:${next.sentBy ?? ""}` : `in:${next.fromAddr}`;
    items.push({ kind: "msg", m, first: side !== lastSide, last: side !== nextSide || !next || dayKey(next.createdAt) !== k });
    lastSide = side;
  });
  const chip = "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border bg-background px-3 text-[13px] font-medium hover:bg-muted";
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="border-b bg-card px-3 py-2.5 md:px-4 space-y-2">
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={onBack} aria-label="Back" className="md:hidden -ml-1 grid size-9 shrink-0 place-items-center rounded-full hover:bg-muted"><ArrowLeft className="w-5 h-5" /></button>
          <Initials name={name} size={40} />
          <div className="min-w-0 flex-1">
            {chat ? <p className="truncate text-[15px] font-semibold leading-tight">{name}</p>
              : <h2 className="text-[15px] font-bold leading-snug [overflow-wrap:anywhere]">{t.subject}</h2>}
            <p className="truncate text-xs text-muted-foreground">{chat ? (t.peerName ? `${t.peer} · ` : "") : `${t.peerName ? `${t.peerName} · ` : ""}${t.peer} · `}{d.mailbox ? `${chat ? "via" : "to"} ${d.mailbox.name}` : ""}</p>
          </div>
          <ViewSwitch view={view} onChange={setView} />
          {meta?.role === "manager" && <button type="button" onClick={remove} title="Remove conversation" aria-label="Remove conversation" className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-red-600"><Trash2 className="w-4 h-4" /></button>}
        </div>
        <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pb-0.5 md:mx-0 md:flex-wrap md:px-0 [scrollbar-width:none]">
          <label className="relative shrink-0">
            <span className="sr-only">Assigned to</span>
            <select value={t.assignedTo ?? ""} onChange={(e) => void patch({ assignedTo: e.target.value || null }, e.target.value ? "Assigned" : "Unassigned")} className="h-8 appearance-none rounded-full border bg-background pl-3 pr-7 text-[13px] font-medium">
              <option value="">Unassigned</option>
              {people.map((u) => <option key={u.id} value={u.id}>{u.id === meta?.me.id ? `${u.name} (me)` : u.name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 w-3.5 h-3.5 -translate-y-1/2 text-muted-foreground" />
          </label>
          {t.status === "open"
            ? <button type="button" onClick={() => void patch({ status: "closed" }, "Closed")} className={chip}><Check className="w-3.5 h-3.5 text-emerald-600" /> Close</button>
            : <button type="button" onClick={() => void patch({ status: "open" }, "Reopened")} className={chip}><RotateCcw className="w-3.5 h-3.5" /> Reopen</button>}
          {meta?.crm && (d.lead
            ? <Link href={`/crm/leads/${d.lead.id}`} className={chip}>Lead: <span className="max-w-[10rem] truncate">{d.lead.name}</span>{d.lead.stage && <span className="text-muted-foreground">· {d.lead.stage}</span>}</Link>
            : <Link href={leadHref} className={chip}><UserPlus className="w-3.5 h-3.5" /> Add to CRM</Link>)}
          {d.others.length > 0 && <span className="shrink-0 text-xs text-muted-foreground">{d.others.length} other conversation{d.others.length === 1 ? "" : "s"} with them</span>}
        </div>
      </header>
      <div onScroll={(e) => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 80; }}
        className={chat
          ? "min-h-0 flex-1 overflow-y-auto bg-[#eef0f6] px-2 py-3 md:px-6 dark:bg-[#0f1320] [background-image:radial-gradient(rgba(0,0,0,0.04)_1px,transparent_1px)] dark:[background-image:radial-gradient(rgba(255,255,255,0.035)_1px,transparent_1px)] [background-size:18px_18px]"
          : "min-h-0 flex-1 overflow-y-auto bg-muted/30 px-3 py-4 md:px-6"}>
        {chat ? (
          <div ref={body} className="mx-auto flex max-w-3xl flex-col">
            <div className="my-2 flex justify-center">
              <span className="max-w-[90%] rounded-lg bg-white/90 px-3 py-1 text-center text-xs font-semibold shadow-sm [overflow-wrap:anywhere] dark:bg-[#1b2133]">{t.subject}</span>
            </div>
            {items.map((it) => it.kind === "day"
              ? <div key={`d-${it.key}`} className="my-3 flex justify-center"><span className="rounded-lg bg-white/90 px-3 py-1 text-[11px] font-medium text-muted-foreground shadow-sm dark:bg-[#1b2133]">{it.label}</span></div>
              : <Bubble key={it.m.id} m={it.m} first={it.first} last={it.last} users={people} subject={t.subject} />)}
            <div ref={end} />
          </div>
        ) : (
          <div ref={body} className="mx-auto max-w-3xl space-y-3">
            {d.messages.map((m) => <MessageCard key={m.id} m={m} users={people} />)}
            <div ref={end} />
          </div>
        )}
      </div>
      <Reply classic={!chat} thread={t} mailbox={d.mailbox} onSent={(text) => { load(); onChanged(); setMsg({ ok: true, text }); }} setMsg={setMsg} />
    </div>
  );
}

/** What's new in an email; the quoted history folds behind "•••". */
function useFolded(m: Message) {
  const [history, setHistory] = useState(false);
  const cut = useMemo(() => m.kind === "note" ? null : m.html ? trimQuotedHtml(m.html) : trimQuotedText(m.text), [m.kind, m.html, m.text]);
  const folded = !!cut?.trimmed && !history;
  const html = m.html ? (folded && cut && "html" in cut ? cut.html : m.html) : null;
  // Short plain replies read as text, not as an email page
  const plain = useMemo(() => html ? simpleHtmlText(html) : null, [html]);
  return {
    html: plain === null ? html : null,
    text: plain ?? (folded && cut && "text" in cut ? cut.text : m.text),
    toggle: cut?.trimmed ? (
      <button type="button" onClick={() => setHistory(!history)} aria-expanded={history} title={history ? "Hide earlier messages" : "Show earlier messages quoted in this email"}
        className="mt-1 inline-flex h-5 items-center rounded-full bg-black/5 px-2 text-[13px] font-bold leading-none tracking-widest text-muted-foreground hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15">
        {history ? "Hide" : "•••"}
      </button>
    ) : null,
  };
}

function Body({ html, text, big }: { html: string | null; text: string | null; big?: boolean }) {
  if (!html) return <p className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${big ? "text-[14.5px] leading-relaxed" : "text-sm"}`}>{text}</p>;
  return <EmailFrame html={html} minHeight={40} />;
}

function MessageCard({ m, users }: { m: Message; users: { id: string; name: string }[] }) {
  const f = useFolded(m);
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
  return (
    <article className={`rounded-2xl border px-4 py-3 ${out ? "border-indigo-200 bg-indigo-50/70 dark:border-indigo-500/30 dark:bg-indigo-500/10" : "bg-card"}`}>
      <header className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-semibold">{out ? by ?? m.fromName ?? m.fromAddr : m.fromName || m.fromAddr}</span>
        {!out && m.fromName && <span className="text-xs text-muted-foreground">{m.fromAddr}</span>}
        <span className="ml-auto text-xs text-muted-foreground">{fullTime(m.createdAt)}</span>
        {out && m.openedAt && <span className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400" title={`${(m.opens ?? 0) > 1 ? `${m.opens} opens. ` : ""}Approximate: some mail apps load pictures on their own`}><CheckCheck className="w-3.5 h-3.5" /> Opened {fullTime(m.openedAt)}</span>}
        <span className="basis-full text-xs text-muted-foreground">To {m.toAddr}{m.cc ? ` · Cc ${m.cc}` : ""}</span>
      </header>
      <Body html={f.html} text={f.text} />
      {f.toggle}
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

const bare = (s: string | null | undefined) => (s ?? "").replace(/^\s*((re|fwd?|aw|sv)\s*:\s*)+/i, "").trim().toLowerCase();

function Bubble({ m, first, last, users, subject }: { m: Message; first: boolean; last: boolean; users: { id: string; name: string }[]; subject: string }) {
  const f = useFolded(m);
  if (m.kind === "note") {
    return (
      <div className="my-1.5 flex justify-center">
        <div className="max-w-[85%] rounded-xl border border-amber-300/70 bg-amber-50 px-3 py-2 text-sm text-amber-950 shadow-sm md:max-w-[70%] dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-50">
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300"><Lock className="w-3 h-3" /> Note by {m.fromName ?? "Teammate"} · {clockTime(m.createdAt)}</p>
          <p className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p>
        </div>
      </div>
    );
  }
  const out = m.direction === "outbound";
  const who = out ? (m.sentBy ? users.find((u) => u.id === m.sentBy)?.name : null) ?? m.fromName ?? m.fromAddr : m.fromName || m.fromAddr;
  const { html, text } = f;
  const newSubject = m.subject && bare(m.subject) !== bare(subject) ? m.subject : null;
  const failed = m.status === "failed";
  return (
    <div className={`flex items-end gap-2 ${out ? "justify-end" : "justify-start"} ${first ? "mt-3" : "mt-1"}`}>
      {!out && <span className="hidden w-8 shrink-0 sm:block">{last && <Initials name={who} size={32} />}</span>}
      <article className={`min-w-0 overflow-hidden px-3 pt-2 pb-1.5 shadow-sm ${html ? "w-full max-w-[92%] sm:max-w-[85%]" : "max-w-[85%] sm:max-w-[75%]"}
        ${out ? "bg-[#dde3ff] text-slate-900 dark:bg-[#2b3570] dark:text-slate-50" : "bg-white text-slate-900 dark:bg-[#1b2133] dark:text-slate-50"}
        rounded-2xl ${last ? (out ? "rounded-br-md" : "rounded-bl-md") : ""} ${failed ? "ring-1 ring-red-400" : ""}`}>
        {first && (
          <p className="mb-0.5 flex min-w-0 items-baseline gap-1.5 text-[12px]">
            <span className={`truncate font-semibold ${out ? "text-indigo-700 dark:text-indigo-200" : "text-emerald-700 dark:text-emerald-300"}`}>{out ? `You · ${who}` : who}</span>
            {!out && m.fromName && <span className="truncate text-muted-foreground">{m.fromAddr}</span>}
          </p>
        )}
        {(m.cc || (out && m.toAddr && first)) && <p className="mb-1 truncate text-[11px] text-muted-foreground">{out && m.toAddr ? `To ${m.toAddr}` : ""}{m.cc ? `${out && m.toAddr ? " · " : ""}Cc ${m.cc}` : ""}</p>}
        {newSubject && <p className="mb-1 text-[13px] font-semibold [overflow-wrap:anywhere]">{newSubject}</p>}
        {html ? <div className="-mx-1.5 overflow-hidden rounded-xl"><Body html={html} text={text} /></div> : <Body html={null} text={text} big />}
        {f.toggle}
        {m.attachments.length > 0 && (
          <ul className="mt-1.5 space-y-1">
            {m.attachments.map((a) => (
              <li key={a.file}>
                <a href={`/api/email/files/${a.file}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-xl bg-black/5 px-2.5 py-2 text-xs hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-indigo-600 dark:bg-black/30"><Paperclip className="w-4 h-4" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{a.name}</span><span className="text-muted-foreground">{size(a.size)}</span></span>
                </a>
              </li>
            ))}
          </ul>
        )}
        <p className={`mt-0.5 flex items-center justify-end gap-1 text-[10.5px] ${failed ? "text-red-600" : "text-muted-foreground"}`} title={`${out ? "Sent" : "Received"} ${fullTime(m.createdAt)}${m.openedAt ? ` · first opened ${fullTime(m.openedAt)}${(m.opens ?? 0) > 1 ? `, ${m.opens} opens` : ""} (approximate: some mail apps load pictures on their own)` : ""}`}>
          {clockTime(m.createdAt)}
          {out && m.openedAt && !failed && <span className="font-medium text-sky-600 dark:text-sky-400">Seen</span>}
          {out && (failed ? <AlertCircle className="w-3.5 h-3.5" /> : m.openedAt ? <CheckCheck className="w-3.5 h-3.5 text-sky-500" aria-label="Opened" /> : m.status === "sent" ? <CheckCheck className="w-3.5 h-3.5" aria-label="Sent" /> : m.status === "queued" || m.status === "sending" ? <Clock className="w-3 h-3" /> : <Check className="w-3.5 h-3.5" />)}
        </p>
        {failed && <p role="alert" className="pb-1 text-xs font-medium text-red-600">Not sent: {m.error}</p>}
      </article>
    </div>
  );
}

function Reply({ classic, thread, mailbox, onSent, setMsg }: { classic?: boolean; thread: Thread; mailbox: Detail["mailbox"]; onSent: (msg: string) => void; setMsg: (m: { ok: boolean; text: string }) => void }) {
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [text, setText] = useState("");
  const [html, setHtml] = useState("");
  const [fmt, setFmt] = usePref<"plain" | "html">("email.compose", ["plain", "html"], "plain");
  const [cc, setCc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  // Grow with the text, like a chat box, up to a limit
  useEffect(() => { const el = ta.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(Math.max(el.scrollHeight, classic ? 84 : 0), classic ? 320 : 200)}px`; }, [text, classic]);
  const rich = fmt === "html" && mode === "reply";
  const hasBody = rich ? htmlHasContent(html) : !!text.trim();
  // Switching keeps what was written
  function toggleFmt() {
    if (rich) { setText(htmlPlainText(html)); setFmt("plain"); }
    else { setHtml(plainToHtml(text)); setFmt("html"); }
  }
  async function send() {
    if (busy || (!hasBody && !files.length)) return;
    setBusy(true);
    const fd = new FormData();
    fd.set("text", rich ? htmlPlainText(html) : text);
    if (rich) fd.set("html", html);
    if (mode === "note") fd.set("note", "1");
    else { fd.set("cc", cc); for (const f of files) fd.append("files", f); }
    const r = await fetch(`/api/email/threads/${thread.id}/reply`, { method: "POST", body: fd }).then(async (x) => ({ ok: x.ok, data: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, data: { error: "Network problem. Try again." } }));
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't send" }); onSent(""); return; }
    setText(""); setHtml(""); setFiles([]); setCc(""); setShowCc(false);
    onSent(mode === "note" ? "Note added" : "Sent");
  }
  const note = mode === "note";
  const can = !busy && (hasBody || (!note && files.length > 0));
  const sendKeys = (e: React.KeyboardEvent) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } };
  return (
    <div className={`shrink-0 border-t px-2 py-2 md:px-4 ${note ? "bg-amber-50 dark:bg-amber-950/30" : "bg-card"}`}>
      <div className="mx-auto max-w-3xl space-y-1.5">
        <div className="flex items-center gap-1" role="tablist" aria-label="Reply or note">
          {([["reply", "Reply", Send], ["note", "Private note", StickyNote]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setTimeout(() => ta.current?.focus(), 0); }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${mode === k
                ? k === "note" ? "bg-amber-200/80 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100" : "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200"
                : "text-muted-foreground hover:bg-muted"}`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
          {!note && <button type="button" onClick={toggleFmt} aria-pressed={rich} title={rich ? "Back to plain text" : "Formatting: bold, lists, links, pictures, or paste HTML"}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${rich ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200" : "text-muted-foreground hover:bg-muted"}`}><Type className="w-3.5 h-3.5" /><span className="max-sm:sr-only">Format</span></button>}
          {!note && <AiDraftButton url={`/api/ai/email-reply/${thread.id}`} hint={rich ? htmlPlainText(html) : text} onText={(t) => rich ? setHtml(plainToHtml(t)) : setText(t)}
            label={(rich ? htmlHasContent(html) : text.trim()) ? "Finish with AI" : "Draft reply"} />}
          {!note && <span className="ml-auto flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground"><span className="truncate max-sm:hidden">To {thread.peer}</span>{!showCc && <><span className="max-sm:hidden">·</span><button type="button" onClick={() => setShowCc(true)} className="shrink-0 font-semibold text-indigo-600">Cc</button></>}</span>}
        </div>
        {!note && showCc && <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Cc: name@company.com, …" aria-label="Cc" className="h-9 w-full rounded-full border bg-background px-4 text-sm outline-none focus:ring-2 focus:ring-indigo-500" />}
        {!note && files.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">{files.map((f, i) => <li key={i} className="inline-flex max-w-[14rem] items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-xs"><Paperclip className="w-3 h-3 shrink-0" /><span className="truncate">{f.name}</span><button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="w-3 h-3" /></button></li>)}</ul>
        )}
        {rich && <EmailEditor value={html} onChange={setHtml} fields={false} minHeight={110} maxHeight={320} onKeyDown={sendKeys} />}
        <div className="flex items-end gap-1.5">
          {!note && <>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 10)); e.target.value = ""; }} />
            <button type="button" onClick={() => fileRef.current?.click()} aria-label="Attach files" title="Attach files" className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"><Paperclip className="w-5 h-5" /></button>
          </>}
          {rich ? <span className="flex-1" /> : <textarea ref={ta} value={text} onChange={(e) => setText(e.target.value)} rows={1} aria-label={note ? "Private note" : "Reply"}
            onKeyDown={(e) => {
              // Enter sends on a keyboard; Shift+Enter (and Enter on a phone) adds a line
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              if (e.metaKey || e.ctrlKey || (!classic && !e.shiftKey && !window.matchMedia("(pointer: coarse)").matches)) { e.preventDefault(); void send(); }
            }}
            placeholder={note ? "Note for your team" : classic ? "Write your reply… (the mailbox signature is added)" : "Message (signature added)"}
            className={`min-h-10 flex-1 resize-none border ${classic ? "max-h-[320px] rounded-xl" : "max-h-[200px] rounded-[20px]"} px-4 py-2 text-[15px] leading-6 outline-none focus:ring-2 ${note ? "border-amber-300 bg-amber-50 focus:ring-amber-500 dark:border-amber-800 dark:bg-amber-950/40" : "bg-background focus:ring-indigo-500"}`} />}
          <button type="button" onClick={send} disabled={!can} aria-label={note ? "Save note" : "Send"} title={note ? "Save note" : "Send"}
            className={`grid size-10 shrink-0 place-items-center rounded-full text-white disabled:opacity-40 ${note ? "bg-amber-500 hover:bg-amber-600" : "bg-indigo-600 hover:bg-indigo-700"}`}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : note ? <Lock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
        <p className="hidden pl-1 text-[11px] text-muted-foreground md:block">{`${classic || rich ? "Ctrl+Enter" : "Enter"} to ${note ? "save" : "send"}${classic || rich ? "" : " · Shift+Enter for a new line"} · ${note ? "only your team sees notes" : `sent from ${mailbox?.address ?? "the mailbox"}`}`}</p>
      </div>
    </div>
  );
}

function Compose({ meta, onClose, onSent }: { meta: Meta; onClose: () => void; onSent: (threadId: string) => void }) {
  const [from, setFrom] = useState(meta.mailboxes[0]?.id ?? "");
  const [to, setTo] = useState(""), [cc, setCc] = useState(""), [subject, setSubject] = useState(""), [text, setText] = useState(""), [html, setHtml] = useState("");
  const [fmt, setFmt] = usePref<"plain" | "html">("email.compose", ["plain", "html"], "plain");
  const rich = fmt === "html";
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const boxes = useMemo(() => meta.mailboxes, [meta.mailboxes]);
  async function send() {
    setBusy(true); setErr("");
    const fd = new FormData();
    fd.set("mailboxId", from); fd.set("to", to); fd.set("cc", cc); fd.set("subject", subject); fd.set("text", rich ? htmlPlainText(html) : text);
    if (rich) fd.set("html", html);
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
        <div className="flex justify-end">
          <button type="button" onClick={() => { if (rich) { setText(htmlPlainText(html)); setFmt("plain"); } else { setHtml(plainToHtml(text)); setFmt("html"); } }} aria-pressed={rich}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${rich ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200" : "text-muted-foreground hover:bg-muted"}`}><Type className="w-3.5 h-3.5" /> {rich ? "Formatted" : "Plain text"}</button>
        </div>
        {rich ? <EmailEditor value={html} onChange={setHtml} fields={false} minHeight={200} maxHeight={420} />
          : <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Write your email…" aria-label="Message" className="block w-full rounded-xl border bg-card px-3 py-2 text-[15px] outline-none focus:ring-2 focus:ring-indigo-500" />}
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
