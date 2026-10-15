"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import Link from "next/link";
import { Search, Send, Phone, MessageSquare, ArrowLeft, AlertCircle, Clock, ExternalLink, Check, CheckCheck, Loader2 } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { LinkLeadMenu } from "./link-lead-menu";
import {
  avatarColor, clockTime, dayKey, dayLabel, formatLeft, formatPhone, initial, listTime,
  messageText, replyWindow, type InboxLead, type InboxMessage,
} from "./chat-utils";

interface Conversation {
  id: string;
  waId: string;
  phone: string;
  name: string | null;
  lastMsg: string | null;
  lastMsgAt: string | null;
  unread: number;
  lead: InboxLead | null;
}
interface ConvDetail extends Conversation { messages: InboxMessage[] }

const displayName = (c: { name: string | null; phone: string }) => c.name ?? formatPhone(c.phone);

function Avatar({ seed, label, size = 40 }: { seed: string; label: string; size?: number }) {
  return (
    <div className={`rounded-full flex items-center justify-center shrink-0 text-white font-medium ${avatarColor(seed)}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {initial(label)}
    </div>
  );
}

function Ticks({ status }: { status: string }) {
  if (status === "failed") return <AlertCircle className="w-3.5 h-3.5 text-red-500" aria-label="Not delivered" />;
  if (status === "read") return <CheckCheck className="w-3.5 h-3.5 text-sky-500" aria-label="Read" />;
  if (status === "delivered") return <CheckCheck className="w-3.5 h-3.5 text-muted-foreground" aria-label="Delivered" />;
  return <Check className="w-3.5 h-3.5 text-muted-foreground" aria-label="Sent" />;
}

export function InboxView() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [selected, setSelected] = useState<ConvDetail | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [, setTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const activeId = useRef<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const fetchConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp/conversations", { cache: "no-store" });
      if (res.ok) setConversations(await res.json());
    } finally { setListLoading(false); }
  }, []);

  useEffect(() => {
    fetchConversations();
    const t = setInterval(fetchConversations, 5000);
    return () => clearInterval(t);
  }, [fetchConversations]);

  // keeps the "time left" label fresh
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  const loadConversation = useCallback(async (id: string) => {
    const res = await fetch(`/api/whatsapp/conversations/${id}`, { cache: "no-store" });
    if (!res.ok || activeId.current !== id) return;
    const data: ConvDetail = await res.json();
    // only re-render when something changed
    setSelected((prev) => {
      if (!prev || prev.id !== data.id) return data;
      const a = prev.messages, b = data.messages;
      const same = a.length === b.length && a.every((m, i) => m.id === b[i].id && m.status === b[i].status);
      return same && prev.lead?.id === data.lead?.id ? prev : data;
    });
  }, []);

  function openConversation(conv: Conversation) {
    activeId.current = conv.id;
    stickRef.current = true;
    setSendError("");
    setText("");
    setSelected({ ...conv, messages: [] });
    setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unread: 0 } : c)));
    loadConversation(conv.id);
  }

  function closeConversation() { activeId.current = null; setSelected(null); }

  useEffect(() => {
    if (!selected?.id) return;
    const id = selected.id;
    const t = setInterval(() => loadConversation(id), 3000);
    return () => clearInterval(t);
  }, [selected?.id, loadConversation]);

  // stay pinned to the newest message unless the user scrolled up to read history
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [selected?.messages?.length, selected?.id]);

  function onScroll() {
    const el = scrollRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  async function sendMessage() {
    if (!text.trim() || !selected || sending) return;
    const body = text.trim();
    const id = selected.id;
    setSending(true);
    setSendError("");
    setText("");
    if (taRef.current) taRef.current.style.height = "auto";
    stickRef.current = true;
    try {
      const sent = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: id, text: body }),
      });
      if (!sent.ok) {
        const data = await sent.json().catch(() => ({}));
        setSendError(data.error || "Message not delivered");
        setText(body); // keep the draft so nothing is lost
      }
      await loadConversation(id);
      fetchConversations();
    } catch {
      setSendError("Could not reach the server");
      setText(body);
    } finally {
      setSending(false);
    }
  }

  async function linkLead(leadId: string) {
    if (!selected) return;
    await fetch(`/api/whatsapp/conversations/${selected.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId }),
    });
    await Promise.all([loadConversation(selected.id), fetchConversations()]);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) =>
      (filter === "all" || c.unread > 0) &&
      (!q || [c.name, c.phone, c.lastMsg, c.lead?.name].some((v) => (v ?? "").toLowerCase().includes(q)))
    );
  }, [conversations, search, filter]);
  const unreadCount = conversations.filter((c) => c.unread > 0).length;

  // thread, grouped by day
  const thread = useMemo(() => {
    if (!selected) return [];
    const out: ({ kind: "day"; key: string; label: string } | { kind: "msg"; msg: InboxMessage; first: boolean })[] = [];
    let lastDay = "";
    let lastDir = "";
    for (const m of selected.messages) {
      const k = dayKey(m.createdAt);
      if (k !== lastDay) { out.push({ kind: "day", key: k, label: dayLabel(m.createdAt) }); lastDay = k; lastDir = ""; }
      out.push({ kind: "msg", msg: m, first: m.direction !== lastDir });
      lastDir = m.direction;
    }
    return out;
  }, [selected]);

  const win = selected ? replyWindow(selected.messages) : null;
  const loadingThread = !!selected && selected.messages.length === 0 && selected.lastMsg !== null;

  return (
    <>
      <Sidebar />

      {/* Conversation list */}
      <div className={`${selected ? "hidden md:flex" : "flex"} w-full md:w-80 lg:w-96 shrink-0 border-r flex-col h-full bg-card`}>
        <div className="px-4 pt-4 pb-3 space-y-3 border-b">
          <h1 className="font-semibold text-lg">WhatsApp</h1>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
            <input
              className="w-full h-9 pl-9 pr-3 rounded-full bg-muted text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder="Search name, number or message"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex gap-1.5">
            {([["all", "All"], ["unread", `Unread${unreadCount ? ` ${unreadCount}` : ""}`]] as const).map(([k, label]) => (
              <button key={k} onClick={() => setFilter(k)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${filter === k ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:bg-muted"}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {listLoading ? (
            <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center px-6 py-16">
              <MessageSquare className="w-8 h-8 text-muted-foreground mb-3 opacity-50" />
              <p className="text-sm font-medium">{conversations.length === 0 ? "No conversations yet" : "Nothing matches"}</p>
              <p className="text-xs text-muted-foreground mt-1">
                {conversations.length === 0 ? "When a customer messages your WhatsApp number, the chat appears here." : "Try a different search or filter."}
              </p>
            </div>
          ) : (
            filtered.map((conv) => {
              const name = displayName(conv);
              const active = selected?.id === conv.id;
              return (
                <button key={conv.id} onClick={() => openConversation(conv)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors border-b border-border/40 ${active ? "bg-accent" : "hover:bg-muted/60"}`}>
                  <Avatar seed={conv.waId} label={name} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={`text-sm truncate ${conv.unread ? "font-semibold" : "font-medium"}`}>{name}</span>
                      <span className={`text-[11px] shrink-0 ${conv.unread ? "text-green-600 dark:text-green-400 font-medium" : "text-muted-foreground"}`}>{listTime(conv.lastMsgAt)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span className={`text-[13px] truncate ${conv.unread ? "text-foreground" : "text-muted-foreground"}`}>{conv.lastMsg ?? "No messages yet"}</span>
                      {conv.unread > 0 && (
                        <span className="shrink-0 min-w-5 h-5 rounded-full bg-green-500 text-white text-[11px] font-semibold flex items-center justify-center px-1.5">{conv.unread}</span>
                      )}
                    </div>
                    {conv.lead && <span className="text-[11px] text-indigo-600 dark:text-indigo-400 truncate block mt-0.5">● {conv.lead.name}</span>}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Chat thread */}
      <div className={`${selected ? "flex" : "hidden md:flex"} flex-1 flex-col min-w-0 h-full`}>
        {!selected ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-8 bg-muted/30">
            <div className="w-20 h-20 rounded-full bg-green-100 dark:bg-green-950 flex items-center justify-center mb-5">
              <MessageSquare className="w-9 h-9 text-green-600 dark:text-green-400" />
            </div>
            <h2 className="font-semibold text-lg mb-1">Your WhatsApp chats</h2>
            <p className="text-sm text-muted-foreground max-w-xs">Pick a conversation on the left to read it and reply.</p>
          </div>
        ) : (
          <>
            {/* Thread header */}
            <div className="px-3 md:px-4 py-2.5 border-b bg-card flex items-center gap-3">
              <button onClick={closeConversation} className="md:hidden p-1.5 -ml-1 rounded-full hover:bg-muted" aria-label="Back to chats">
                <ArrowLeft className="w-5 h-5" />
              </button>
              <Avatar seed={selected.waId} label={displayName(selected)} size={38} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">{displayName(selected)}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {formatPhone(selected.phone)}
                  {win && (
                    <span className={win.open ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400"}>
                      {" · "}{win.open ? `Reply window open, ${formatLeft(win.msLeft)}` : "Reply window closed"}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {selected.lead ? (
                  <Link href={`/leads/${selected.lead.id}`}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium hover:bg-muted max-w-48">
                    <span className="truncate">{selected.lead.name}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 text-muted-foreground" />
                  </Link>
                ) : (
                  <LinkLeadMenu phone={selected.phone} onPick={linkLead} />
                )}
                <a href={`tel:+${selected.phone.replace(/\D/g, "")}`} title="Call" aria-label="Call"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground">
                  <Phone className="w-4 h-4" />
                </a>
              </div>
            </div>

            {/* Messages on a chat wallpaper */}
            <div ref={scrollRef} onScroll={onScroll}
              className="flex-1 overflow-y-auto px-3 md:px-8 py-4 bg-[#efeae2] dark:bg-[#0b141a] [background-image:radial-gradient(rgba(0,0,0,0.045)_1px,transparent_1px)] dark:[background-image:radial-gradient(rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:18px_18px]">
              {loadingThread && <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
              {selected.messages.length === 0 && !loadingThread && (
                <p className="text-center text-sm text-muted-foreground py-8">No messages yet.</p>
              )}
              <div className="max-w-3xl mx-auto flex flex-col">
                {thread.map((item) =>
                  item.kind === "day" ? (
                    <div key={`d-${item.key}`} className="flex justify-center my-3">
                      <span className="text-[11px] font-medium px-3 py-1 rounded-lg bg-white/90 dark:bg-[#182229] text-muted-foreground shadow-sm">{item.label}</span>
                    </div>
                  ) : (
                    <Bubble key={item.msg.id} msg={item.msg} first={item.first} />
                  )
                )}
              </div>
            </div>

            {/* Composer */}
            <div className="border-t bg-card px-3 md:px-4 py-3">
              {win && !win.open ? (
                <div className="flex items-start gap-2.5 text-sm rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-4 py-3">
                  <Clock className="w-4 h-4 mt-0.5 shrink-0" />
                  <p>
                    <span className="font-medium">The 24-hour reply window is closed.</span>{" "}
                    WhatsApp only allows free-form replies within 24 hours of the customer&apos;s last message. Wait for them to write again.
                  </p>
                </div>
              ) : (
                <>
                  {sendError && (
                    <div role="alert" className="flex items-start gap-2 mb-2 text-xs rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-3 py-2">
                      <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> <span className="min-w-0 break-words">{sendError}</span>
                    </div>
                  )}
                  <div className="flex items-end gap-2">
                    <textarea
                      ref={taRef}
                      className="flex-1 resize-none rounded-2xl border bg-background px-4 py-2.5 text-sm max-h-36 focus:outline-none focus:ring-2 focus:ring-green-500"
                      placeholder="Type a message"
                      value={text}
                      rows={1}
                      onChange={(e) => {
                        setText(e.target.value);
                        e.target.style.height = "auto";
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 144)}px`;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
                      }}
                    />
                    <button
                      onClick={sendMessage}
                      disabled={!text.trim() || sending}
                      aria-label="Send message"
                      className="h-10 w-10 rounded-full bg-green-500 hover:bg-green-600 text-white flex items-center justify-center shrink-0 disabled:opacity-40 disabled:hover:bg-green-500 transition-colors"
                    >
                      {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1.5 pl-1">Enter to send · Shift + Enter for a new line</p>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

function Bubble({ msg, first }: { msg: InboxMessage; first: boolean }) {
  const out = msg.direction === "outbound";
  const media = !msg.body && msg.type !== "text";
  return (
    <div className={`flex ${out ? "justify-end" : "justify-start"} ${first ? "mt-2" : "mt-0.5"}`}>
      <div
        className={`relative max-w-[85%] md:max-w-[70%] px-3 pt-1.5 pb-1 text-sm shadow-sm rounded-lg ${
          out
            ? `bg-[#d9fdd3] dark:bg-[#005c4b] text-neutral-900 dark:text-neutral-50 ${first ? "rounded-tr-none" : ""}`
            : `bg-white dark:bg-[#202c33] text-neutral-900 dark:text-neutral-50 ${first ? "rounded-tl-none" : ""}`
        }`}
      >
        {first && (
          <span aria-hidden className={`absolute top-0 w-2 h-2.5 ${out ? "-right-2 text-[#d9fdd3] dark:text-[#005c4b]" : "-left-2 text-white dark:text-[#202c33]"}`}>
            <svg viewBox="0 0 8 10" className="w-full h-full fill-current">
              {out ? <path d="M0 0h8L0 10z" /> : <path d="M8 0H0l8 10z" />}
            </svg>
          </span>
        )}
        <p className={`whitespace-pre-wrap break-words ${media ? "italic text-muted-foreground" : ""}`}>{messageText(msg)}</p>
        <div className="flex items-center justify-end gap-1 -mt-0.5 float-right ml-3 translate-y-0.5">
          <span className="text-[10px] text-neutral-500 dark:text-neutral-300/70">{clockTime(msg.createdAt)}</span>
          {out && <Ticks status={msg.status} />}
        </div>
        <div className="clear-both" />
        {out && msg.status === "failed" && <p className="text-[11px] text-red-600 dark:text-red-400 pb-0.5">Not delivered</p>}
      </div>
    </div>
  );
}
