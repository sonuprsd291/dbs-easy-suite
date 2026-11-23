"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUpRight, ChevronDown, Link2, MessagesSquare, Search, Send, Users, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useId, useRef, useState, type FormEvent } from "react";
import { CHAT_MAX_MESSAGE, chatHref, chatRecord, type ChatMessage, type ChatRecord, type ChatThread, type ChatView } from "@/lib/team-chat-types";

import { useChatViewport } from "./use-chat-viewport";

const POLL_MS = 5_000;
const timestamp = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });
const messageDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

function ConversationAvatar({ thread, name }: { thread: string; name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word.charAt(0).toUpperCase()).join("");
  return <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-500/10 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
    {thread ? initials : <Users className="size-[17px]" />}
  </span>;
}

function ConversationDirectory({ threads, selected, onSelect }: {
  threads: ChatThread[]; selected: string; onSelect: (thread: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  const visible = threads.filter(item => item.name.toLowerCase().includes(query));
  const teammates = visible.filter(item => item.id).sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0));
  const room = visible.find(item => !item.id);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="relative mx-3 mt-3 mb-2">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input type="search" aria-label="Find a teammate" placeholder="Find a teammate" value={filter} onChange={e => setFilter(e.target.value)}
          className="h-11 w-full rounded-xl border bg-background pr-2 pl-9 text-base focus-visible:outline-2 focus-visible:outline-indigo-500 md:text-sm" />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {(room || teammates.length > 0) ? (
          <ul className="space-y-0.5">
            {[...(room ? [room] : []), ...teammates].map(item => (
              <li key={item.id}>
                <button type="button" onClick={() => onSelect(item.id)} aria-pressed={item.id === selected}
                  className={`flex min-h-12 w-full min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-indigo-500 ${item.id === selected ? "bg-indigo-500/10 font-semibold" : ""}`}>
                  <ConversationAvatar thread={item.id} name={item.name} />
                  <span className={`min-w-0 truncate ${item.unread ? "font-semibold" : ""}`}>{item.name}</span>
                  {item.unread > 0 && <span aria-label={`${item.unread} unread`} className="ml-auto rounded-full bg-indigo-600 px-1.5 py-0.5 text-xs font-semibold text-white">{item.unread > 99 ? "99+" : item.unread}</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="px-3 py-6 text-center text-sm text-muted-foreground">{query ? "No matching conversations." : "Loading conversations…"}</p>}
      </div>
    </div>
  );
}

type Selection = { thread: string; share: ChatRecord | null };

export function TeamChat() {
  const params = useSearchParams();
  const page = useRef<HTMLElement>(null);
  useChatViewport(page);
  const selection = { thread: params.get("with") ?? "", share: chatRecord(params.get("share"), params.get("record")) };
  return (
    <main ref={page} className="team-chat-page flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-2 pt-3 pb-2 sm:px-5 md:p-6">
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
  const [choosing, setChoosing] = useState(false);
  const chooserId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const closePicker = useRef<HTMLButtonElement>(null);
  const [drafts, setDrafts] = useState(() => new Map<string, string>());
  const { thread, share } = selection;
  const current = threads.find(item => item.id === thread);

  function changeDraft(text: string) {
    setDrafts(previous => {
      const updated = new Map(previous);
      if (text) updated.set(thread, text);
      else updated.delete(thread);
      return updated;
    });
  }

  useEffect(() => {
    if (compact) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const onChange = () => { if (desktop.matches) setChoosing(false); };
    desktop.addEventListener("change", onChange);
    return () => desktop.removeEventListener("change", onChange);
  }, [compact]);

  const currentName = current?.name ?? (thread ? "Conversation" : "Team room");
  const unreadElsewhere = threads.reduce((total, item) => total + (item.id === thread ? 0 : item.unread), 0);

  function setPicker(open: boolean) {
    setChoosing(open);
    requestAnimationFrame(() => (open ? closePicker : trigger).current?.focus());
  }

  return (
    <div className={`flex min-h-0 flex-1 flex-col overflow-hidden bg-card ${compact ? "" : "rounded-xl border md:grid md:grid-cols-[minmax(12rem,17rem)_minmax(0,1fr)]"}`}>
      {!compact && (
        <aside aria-label="Conversations" className="hidden min-h-0 flex-col border-r bg-muted/25 md:flex">
          <ConversationDirectory threads={threads} selected={thread} onSelect={id => { if (id !== thread) onSelect(id); }} />
        </aside>
      )}
      <section aria-label={currentName} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="shrink-0 border-b bg-card px-2 py-1.5 md:px-3">
          <button ref={trigger} type="button" aria-expanded={choosing} aria-controls={choosing ? chooserId : undefined}
            aria-label={`Choose conversation, current: ${currentName}${unreadElsewhere ? `, ${unreadElsewhere} unread in other conversations` : ""}`} onClick={() => setPicker(true)}
            className={`flex min-h-12 w-full min-w-0 items-center gap-2.5 rounded-xl px-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-indigo-500 ${compact ? "" : "md:hidden"}`}>
            <ConversationAvatar thread={thread} name={currentName} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{currentName}</span>
              <span className="block text-xs text-muted-foreground">{thread ? "Direct message" : "Workspace room"}</span>
            </span>
            {unreadElsewhere > 0 && <span aria-hidden className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-xs font-semibold text-white">{unreadElsewhere > 99 ? "99+" : unreadElsewhere}</span>}
            <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </button>
          {!compact && <div className="hidden min-h-12 items-center gap-2.5 px-2 md:flex">
            <ConversationAvatar thread={thread} name={currentName} />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold">{currentName}</h2>
              <p className="text-xs text-muted-foreground">{thread ? "Direct message" : "Workspace room"}</p>
            </div>
          </div>}
        </header>
        {choosing && (
          <section id={chooserId} aria-label="Choose a conversation"
            className={`absolute inset-0 z-10 flex min-h-0 flex-col bg-card ${compact ? "" : "md:hidden"}`}
            onKeyDown={event => {
              if (event.key === "Escape") { event.stopPropagation(); setPicker(false); }
            }}>
            <header className="flex shrink-0 items-center gap-2 border-b px-2 py-1.5">
              <button ref={closePicker} type="button" aria-label="Back to messages" onClick={() => setPicker(false)}
                className="grid size-11 place-items-center rounded-lg hover:bg-muted focus-visible:outline-2 focus-visible:outline-indigo-500"><ArrowLeft aria-hidden className="size-5" /></button>
              <h2 className="text-sm font-semibold">Conversations</h2>
            </header>
            <ConversationDirectory threads={threads} selected={thread} onSelect={id => {
              setPicker(false);
              if (id !== thread) onSelect(id);
            }} />
          </section>
        )}
        <div className="flex min-h-0 flex-1 flex-col" inert={choosing}>
          <Conversation key={thread} thread={thread} share={share} active={active} reading={!choosing}
            name={currentName} body={drafts.get(thread) ?? ""} onBody={changeDraft}
            onThreads={setThreads} onClearShare={onClearShare} onTeamRoom={() => onSelect("")} />
        </div>
      </section>
    </div>
  );
}

function Conversation({ thread, share, active, reading, name, body, onBody, onThreads, onClearShare, onTeamRoom }: {
  thread: string;
  share: ChatRecord | null;
  active: boolean;
  reading: boolean;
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
  const [atBottom, setAtBottom] = useState(true);
  const latestPage = useRef<ChatMessage[]>([]);
  const requestNo = useRef(0);
  const readThrough = useRef(0);
  const follow = useRef(true);
  const list = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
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
      if (active && reading && newest > readThrough.current && follow.current && document.visibilityState === "visible") {
        const read = await fetch(api, { method: "PATCH", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: newest }) });
        if (!read.ok || signal?.aborted || request !== requestNo.current) return;
        const { unread } = await read.json() as { unread: number };
        readThrough.current = Math.max(readThrough.current, newest);
        onThreads(current => current.map(item => item.id === thread ? { ...item, unread } : item));
      }
    } catch (err) {
      if (!signal?.aborted && request === requestNo.current) setLoadError(err instanceof Error ? err.message : "Could not load messages.");
    }
  }, [active, api, onThreads, reading, thread]);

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

  const ready = view !== null;
  useLayoutEffect(() => {
    const input = composer.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 112)}px`;
    const messages = list.current;
    if (messages && follow.current) messages.scrollTop = messages.scrollHeight;
  }, [body, ready]);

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
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-sm text-muted-foreground" role="status">
        <MessagesSquare aria-hidden className="size-6 text-indigo-500/70" />
        <span>{loadError || "Loading conversation…"}</span>
        {loadError && <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => void refresh()} className="min-h-11 rounded-lg border px-3 hover:bg-muted">Retry</button>
          {thread && <button type="button" onClick={onTeamRoom} className="min-h-11 rounded-lg px-3 text-indigo-700 hover:bg-muted dark:text-indigo-300">Open Team room</button>}
        </div>}
      </div>
    );
  }

  return (
    <>
      {loadError && <p role="status" className="shrink-0 border-b bg-amber-500/10 px-3 py-2 text-sm">{loadError}</p>}
      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-muted/25">
        <div ref={list} tabIndex={0} aria-label="Messages" className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4"
          onScroll={e => {
            const el = e.currentTarget;
            const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
            follow.current = nearBottom;
            setAtBottom(nearBottom);
          }}>
          {!historyComplete && view.hasOlder && <div className="mb-3 text-center">
            <button type="button" disabled={loadingOlder} onClick={older}
              className="min-h-11 rounded-full border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50">
              {loadingOlder ? "Loading…" : "Load older messages"}
            </button>
          </div>}
          {messages.length ? <ol className="space-y-2">
            {messages.map((message, index) => {
              const currentDate = new Date(message.createdAt);
              const previous = messages[index - 1];
              const day = messageDay.format(currentDate);
              const newDay = !previous || day !== messageDay.format(new Date(previous.createdAt));
              const mine = message.senderId === view.me;
              const showName = !mine && (newDay || previous.senderId !== message.senderId || currentDate.getTime() - Date.parse(previous.createdAt) > 300_000);
              return (
                <li key={message.id}>
                  {newDay && <div className="my-3 flex items-center gap-3 text-xs font-medium text-muted-foreground">
                    <span aria-hidden className="h-px flex-1 bg-border" />
                    <span>{day}</span>
                    <span aria-hidden className="h-px flex-1 bg-border" />
                  </div>}
                  <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[88%] space-y-1 border px-3 py-2 ${mine ? "rounded-2xl rounded-br-md border-indigo-500/15 bg-indigo-500/10" : "rounded-2xl rounded-bl-md bg-card"}`}>
                      {showName && <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">{message.senderName}</p>}
                      {message.body && <p className="whitespace-pre-wrap text-sm leading-5 [overflow-wrap:anywhere]">{message.body}</p>}
                      {message.link && <Link href={message.link.href}
                        className="flex max-w-full items-center gap-2 rounded-lg border bg-background/80 px-2.5 py-2 text-sm font-medium text-indigo-700 hover:bg-muted dark:text-indigo-300">
                        <Link2 aria-hidden className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{message.link.label}</span>
                        <ArrowUpRight aria-hidden className="size-3 shrink-0" />
                      </Link>}
                      {!message.body && !message.link && <p className="text-sm text-muted-foreground">Shared record unavailable.</p>}
                      <time dateTime={message.createdAt} className="block text-right text-[11px] text-muted-foreground">{timestamp.format(currentDate)}</time>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol> : <div className="grid h-full min-h-20 place-content-center justify-items-center gap-2 text-center text-sm text-muted-foreground">
            <span className="grid size-11 place-items-center rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"><MessagesSquare aria-hidden className="size-5" /></span>
            No messages yet
          </div>}
        </div>
        {!atBottom && <button type="button" onClick={() => {
          const el = list.current;
          if (!el) return;
          follow.current = true;
          el.scrollTop = el.scrollHeight;
          setAtBottom(true);
          void refresh();
        }} className="absolute right-3 bottom-2 flex min-h-10 items-center gap-1.5 rounded-full border bg-card px-3 text-xs font-medium shadow-md hover:bg-muted">
          <ArrowDown aria-hidden className="size-4" /> Jump to latest
        </button>}
      </div>
      <form onSubmit={send} className="shrink-0 space-y-2 border-t bg-card p-2.5 sm:p-3">
        {share && (
          <div className="flex items-center gap-2 rounded-xl border bg-muted/50 px-2.5 py-1 text-sm">
            <Link2 aria-hidden className="size-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
            <div className="min-w-0 flex-1">
              <span className="block text-xs text-muted-foreground">Shared record</span>
              <span className="block truncate font-medium">{loadingShare ? "Loading…" : activeLink?.label || "Unavailable"}</span>
            </div>
            <button type="button" onClick={() => onClearShare(thread, share)} aria-label="Remove shared record" className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-muted"><X className="size-4" /></button>
          </div>
        )}
        {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
        <div className="flex items-end gap-2">
          <textarea ref={composer} aria-label="Message" rows={1} maxLength={CHAT_MAX_MESSAGE} value={body} readOnly={sending} onChange={e => onBody(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={thread ? `Message ${name ?? ""}` : "Message the team"}
            className="min-h-11 min-w-0 flex-1 resize-none rounded-xl border bg-background px-3 py-2.5 text-base leading-5 focus-visible:outline-2 focus-visible:outline-indigo-500 md:text-sm" />
          <button type="submit" aria-label={sending ? "Sending message" : "Send message"} title="Send message" disabled={sending || loadingShare || (!body.trim() && !activeLink)}
            className="grid size-11 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:opacity-50">
            <Send aria-hidden className="size-[18px]" />
          </button>
        </div>
      </form>
    </>
  );
}
