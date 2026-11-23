"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Link2, MessagesSquare, Search, Send, Users, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CHAT_MAX_MESSAGE, chatHref, chatRecord, type ChatMessage, type ChatRecord, type ChatThread, type ChatView } from "@/lib/team-chat-types";

const POLL_MS = 5_000;
const timestamp = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});

type Selection = { thread: string; share: ChatRecord | null };

export function TeamChat() {
  const params = useSearchParams();
  const selection = { thread: params.get("with") ?? "", share: chatRecord(params.get("share"), params.get("record")) };
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-3 pt-4 pb-3 sm:px-5 md:p-6">
      <h1 className="mb-3 text-2xl font-bold tracking-tight md:mb-4 md:text-3xl">Team Chat</h1>
      <ChatSurface selection={selection}
        onSelect={thread => window.history.pushState(null, "", chatHref(thread, selection.share))}
        onClearShare={(thread, share) => {
          const current = new URLSearchParams(window.location.search);
          if (window.location.pathname === "/team-chat" && (current.get("with") ?? "") === thread
            && current.get("share") === share.kind && current.get("record") === share.id) {
            window.history.replaceState(null, "", chatHref(thread));
          }
        }} />
    </main>
  );
}

export function ChatSurface({ selection, onSelect, onClearShare, compact = false, active = true }: {
  selection: Selection;
  onSelect: (thread: string) => void;
  onClearShare: (thread: string, share: ChatRecord) => void;
  compact?: boolean;
  active?: boolean;
}) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [filter, setFilter] = useState("");
  const [drafts, setDrafts] = useState(() => new Map<string, string>());
  const { thread, share } = selection;
  const visibleThreads = threads.filter(item => !item.id || item.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const current = threads.find(item => item.id === thread);

  function changeDraft(text: string) {
    setDrafts(previous => {
      const updated = new Map(previous);
      if (text) updated.set(thread, text);
      else updated.delete(thread);
      return updated;
    });
  }

  return (
    <div className={`flex min-h-0 flex-1 flex-col overflow-hidden bg-card ${compact ? "" : "rounded-xl border md:grid md:grid-cols-[minmax(10rem,17rem)_minmax(0,1fr)]"}`}>
      {!compact && (
        <aside aria-label="Conversations" className="hidden min-h-0 flex-col border-r bg-muted/30 md:flex">
          <label className="relative m-3">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <input aria-label="Find a teammate" placeholder="Find a teammate" value={filter} onChange={e => setFilter(e.target.value)}
              className="h-9 w-full rounded-lg border bg-background pl-8 pr-2 text-sm" />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {visibleThreads.map(item => (
              <button key={item.id} type="button" onClick={() => { if (item.id !== thread) onSelect(item.id); }}
                aria-pressed={item.id === thread}
                className={`flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm hover:bg-accent ${item.id === thread ? "bg-accent font-semibold" : ""}`}>
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo-500/10 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  {item.id ? item.name.slice(0, 1).toUpperCase() : <Users className="size-4" />}
                </span>
                <span className={`min-w-0 truncate ${item.unread ? "font-semibold" : ""}`}>{item.name}</span>
                {item.unread > 0 && <span aria-label={`${item.unread} unread`} className="ml-auto rounded-full bg-indigo-600 px-1.5 text-xs text-white">{item.unread > 99 ? "99+" : item.unread}</span>}
              </button>
            ))}
          </div>
        </aside>
      )}
      <section aria-label={current?.name || "Conversation"} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-w-0 items-center gap-2 border-b p-3 md:px-4">
          <select aria-label="Conversation" className={`w-full rounded-lg border bg-background px-3 py-2 text-sm ${compact ? "" : "md:hidden"}`}
            value={thread} onChange={e => onSelect(e.target.value)} disabled={threads.length === 0}>
            {!current && <option value={thread}>{thread ? "Select a conversation" : "Team room"}</option>}
            {threads.map(item => <option key={item.id} value={item.id}>{item.name}{item.unread ? ` (${item.unread} unread)` : ""}</option>)}
          </select>
          {!compact && <div className="hidden min-w-0 md:block">
            <h2 className="truncate font-semibold">{current?.name ?? (thread ? "Conversation" : "Team room")}</h2>
            <p className="text-xs text-muted-foreground">{thread ? "Direct message" : "Visible to teammates with Team Chat access"}</p>
          </div>}
        </header>
        <Conversation key={thread} thread={thread} share={share} active={active}
          name={current?.name} body={drafts.get(thread) ?? ""} onBody={changeDraft}
          onThreads={setThreads} onClearShare={onClearShare} onTeamRoom={() => onSelect("")} />
      </section>
    </div>
  );
}

function Conversation({ thread, share, active, name, body, onBody, onThreads, onClearShare, onTeamRoom }: {
  thread: string;
  share: ChatRecord | null;
  active: boolean;
  name?: string;
  body: string;
  onBody: (text: string) => void;
  onThreads: React.Dispatch<React.SetStateAction<ChatThread[]>>;
  onClearShare: (thread: string, share: ChatRecord) => void;
  onTeamRoom: () => void;
}) {
  const href = chatHref(thread, share);
  const api = "/api" + href;
  const [view, setView] = useState<ChatView | null>(null);
  const [viewFor, setViewFor] = useState("");
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [historyComplete, setHistoryComplete] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [sending, setSending] = useState(false);
  const latestPage = useRef<ChatMessage[]>([]);
  const requestNo = useRef(0);
  const readThrough = useRef(0);
  const follow = useRef(true);
  const list = useRef<HTMLDivElement>(null);
  const prependOffset = useRef<number | null>(null);
  const pending = useRef<{ key: string; id: string } | null>(null);
  const sendLock = useRef(false);
  const mounted = useRef(false);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const request = ++requestNo.current;
    try {
      const res = await fetch(api, { signal, cache: "no-store" });
      const data = await res.json();
      if (signal?.aborted || request !== requestNo.current) return;
      if (!res.ok) {
        if ([401, 403, 404].includes(res.status)) {
          setView(null);
          setHistory([]);
          setHistoryComplete(false);
          latestPage.current = [];
          if (res.status !== 404) onThreads([]);
        }
        throw new Error(data.error || "Could not load this conversation.");
      }
      const next = data as ChatView;
      const first = next.messages[0]?.id;
      const newest = next.messages.at(-1)?.id ?? 0;
      const previous = latestPage.current;
      if (first && previous.length) {
        if (first > previous[previous.length - 1].id) {
          setHistory([]);
          setHistoryComplete(false);
        } else {
          const shifted = previous.filter(message => message.id < first);
          if (shifted.length) setHistory(history => [...history, ...shifted]);
        }
      }
      latestPage.current = next.messages;
      setView(next);
      setViewFor(api);
      onThreads(next.threads);
      setLoadError("");
      if (active && newest > readThrough.current && follow.current && document.visibilityState === "visible") {
        const read = await fetch(api, { method: "PATCH", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: newest }) });
        if (!read.ok || signal?.aborted || request !== requestNo.current) return;
        const { unread } = await read.json() as { unread: number };
        readThrough.current = Math.max(readThrough.current, newest);
        onThreads(current => current.map(item => item.id === thread ? { ...item, unread } : item));
      }
    } catch (err) {
      if (!signal?.aborted && request === requestNo.current) setLoadError(err instanceof Error ? err.message : "Could not load messages.");
    }
  }, [active, api, onThreads, thread]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (document.visibilityState === "visible") await refresh(controller.signal);
      if (!controller.signal.aborted) timer = setTimeout(poll, POLL_MS);
    };
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(controller.signal); };
    void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, refresh]);

  // Preserve position when older messages are prepended and follow replies only near the bottom.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (prependOffset.current !== null) {
      el.scrollTop = el.scrollHeight - prependOffset.current;
      prependOffset.current = null;
    } else if (follow.current) el.scrollTop = el.scrollHeight;
  }, [view?.messages, history]);

  const firstLatest = view?.messages[0]?.id ?? Infinity;
  const messages = [...history.filter(message => message.id < firstLatest), ...(view?.messages ?? [])];
  const loadingShare = !!share && viewFor !== api;
  const activeLink = share && !loadingShare ? view?.shared ?? null : null;

  async function older() {
    const first = messages[0]?.id;
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    setActionError("");
    try {
      const res = await fetch(`${api}${api.includes("?") ? "&" : "?"}before=${first}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load older messages.");
      if (!mounted.current) return;
      if (list.current) prependOffset.current = list.current.scrollHeight - list.current.scrollTop;
      setHistory(previous => Array.from(new Map([...(data as ChatView).messages, ...previous].map(message => [message.id, message])).values()));
      setHistoryComplete(!data.hasOlder);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not load older messages.");
    } finally { setLoadingOlder(false); }
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if ((!body.trim() && !activeLink) || sendLock.current || !view || loadingShare) return;
    sendLock.current = true;
    setSending(true);
    setActionError("");
    const record = activeLink ? share : null;
    const key = JSON.stringify([body.trim(), record]);
    try {
      if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() };
      const res = await fetch("/api" + chatHref(thread), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, record, clientId: pending.current.id }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Could not send the message.");
      }
      pending.current = null;
      onBody("");
      if (share) onClearShare(thread, share);
      if (mounted.current) {
        follow.current = true;
        if (!share) await refresh();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not send the message. Try again.");
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  if (!view) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-3 text-sm text-muted-foreground" role="status">
        <span>{loadError || "Loading conversation…"}</span>
        {loadError && thread && <button type="button" onClick={onTeamRoom} className="font-medium text-indigo-600 hover:underline">Open Team room</button>}
      </div>
    );
  }

  return (
    <>
      {loadError && <p role="status" className="border-b bg-amber-500/10 px-4 py-2 text-sm">{loadError}</p>}
      <div ref={list} tabIndex={0} aria-label="Messages" className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5"
        onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96; }}>
        {!historyComplete && view.hasOlder && <div className="mb-4 text-center">
          <button type="button" disabled={loadingOlder} onClick={older}
            className="rounded-lg border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50">
            {loadingOlder ? "Loading…" : "Load older messages"}
          </button>
        </div>}
        {messages.length ? <ol className="space-y-3">
          {messages.map(message => (
            <li key={message.id} className={`flex ${message.senderId === view.me ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[90%] space-y-1 rounded-xl px-3 py-2 sm:max-w-[84%] ${message.senderId === view.me ? "bg-indigo-500/10" : "bg-muted"}`}>
                <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-semibold">{message.senderId === view.me ? "You" : message.senderName}</span>
                  <time dateTime={message.createdAt} className="text-muted-foreground">{timestamp.format(new Date(message.createdAt))}</time>
                </div>
                {message.body && <p className="whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{message.body}</p>}
                {message.link && <Link href={message.link.href}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-background/80 px-2 py-1.5 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">
                  <Link2 aria-hidden className="size-4 shrink-0" /><span className="break-words [overflow-wrap:anywhere]">{message.link.label}</span>
                </Link>}
                {!message.body && !message.link && <p className="text-sm text-muted-foreground">Shared record unavailable.</p>}
              </div>
            </li>
          ))}
        </ol> : <div className="grid h-full min-h-24 place-content-center justify-items-center gap-2 text-center text-sm text-muted-foreground">
          <MessagesSquare aria-hidden className="size-6" /> No messages yet
        </div>}
      </div>
      <form onSubmit={send} className="space-y-2 border-t p-3 md:p-4">
        {share && (
          <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
            <Link2 aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{loadingShare ? "Loading shared record…" : activeLink?.label || "Shared record unavailable"}</span>
            <button type="button" onClick={() => onClearShare(thread, share)} aria-label="Remove shared record" className="rounded-md p-1 hover:bg-accent"><X className="size-4" /></button>
          </div>
        )}
        {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
        <div className="flex items-end gap-2">
          <textarea aria-label="Message" rows={2} maxLength={CHAT_MAX_MESSAGE} value={body} readOnly={sending} onChange={e => onBody(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={thread ? `Message ${name ?? ""}` : "Message the team"}
            className="min-h-11 min-w-0 flex-1 resize-y rounded-lg border bg-background px-3 py-2 text-sm" />
          <button type="submit" disabled={sending || loadingShare || (!body.trim() && !activeLink)}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            <Send aria-hidden className="size-4" /> {sending ? "Sending…" : "Send"}
          </button>
        </div>
      </form>
    </>
  );
}
