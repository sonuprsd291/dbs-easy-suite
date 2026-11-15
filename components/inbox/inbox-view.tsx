"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { Search, Phone, MessageSquare, ArrowLeft, ExternalLink, EyeOff, MailOpen, PanelRight } from "lucide-react";
import { ConversationListSkeleton } from "@/components/ui/skeletons";
import { Sidebar } from "@/components/layout/sidebar";
import { LinkLeadMenu } from "./link-lead-menu";
import { ChatPanel } from "./chat-panel";
import { ContactPanel } from "./contact-panel";
import { avatarColor, formatLeft, formatPhone, initial, listTime, replyWindow, type InboxLead } from "./chat-utils";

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

const displayName = (c: { name: string | null; phone: string }) => c.name ?? formatPhone(c.phone);

function Avatar({ seed, label, size = 40 }: { seed: string; label: string; size?: number }) {
  return (
    <div className={`rounded-full flex items-center justify-center shrink-0 text-white font-medium ${avatarColor(seed)}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {initial(label)}
    </div>
  );
}

export function InboxView() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [panelOpen, setPanelOpen] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem("crm.inbox.details");
      setPanelOpen(v === null ? window.innerWidth >= 1280 : v === "1");
    } catch { setPanelOpen(window.innerWidth >= 1280); }
  }, []);
  function togglePanel(open: boolean) {
    setPanelOpen(open);
    try { localStorage.setItem("crm.inbox.details", open ? "1" : "0"); } catch {}
  }

  const fetchConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp/conversations", { cache: "no-store" });
      if (res.ok) setConversations(await res.json());
    } finally { setListLoading(false); }
  }, []);

  useEffect(() => {
    fetchConversations();
    const t = setInterval(() => { if (!document.hidden) fetchConversations(); }, 8000);
    const onVisible = () => { if (!document.hidden) fetchConversations(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [fetchConversations]);

  async function setUnread(id: string, unread: boolean) {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, unread: unread ? Math.max(c.unread, 1) : 0 } : c)));
    await fetch(`/api/whatsapp/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ unread }) }).catch(() => {});
    fetchConversations();
  }

  // On a phone a chat replaces the list, so the browser/phone Back button should return to the list, not leave the WhatsApp tab
  const pushed = useRef(false);
  useEffect(() => {
    const onPop = () => { pushed.current = false; setSelectedId(null); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const closeChat = useCallback(() => {
    if (pushed.current) history.back(); else setSelectedId(null);
  }, []);

  function openConversation(conv: Conversation) {
    if (window.matchMedia("(max-width: 767px)").matches && !pushed.current) {
      history.pushState({ ...(history.state ?? {}), crmChat: true }, "");
      pushed.current = true;
    }
    setSelectedId(conv.id);
    setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unread: 0 } : c)));
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) =>
      (filter === "all" || c.unread > 0) &&
      (!q || [c.name, c.phone, c.lastMsg, c.lead?.name].some((v) => (v ?? "").toLowerCase().includes(q)))
    );
  }, [conversations, search, filter]);
  const unreadCount = conversations.filter((c) => c.unread > 0).length;

  return (
    <>
      <Sidebar />

      {/* Conversation list */}
      <div className={`${selectedId ? "hidden md:flex" : "flex"} w-full md:w-80 lg:w-96 shrink-0 border-r flex-col h-full bg-card`}>
        <div className="px-4 pt-4 pb-3 space-y-3 border-b">
          <h1 className="font-semibold text-lg">WhatsApp</h1>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground pointer-events-none" />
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
            <ConversationListSkeleton />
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
              const active = selectedId === conv.id;
              return (
                <div key={conv.id} className="group relative">
                <button onClick={() => openConversation(conv)}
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
                <button onClick={() => setUnread(conv.id, conv.unread === 0)}
                  title={conv.unread > 0 ? "Mark as read" : "Mark as unread"} aria-label={conv.unread > 0 ? "Mark as read" : "Mark as unread"}
                  className="absolute right-3 top-9 h-6 w-6 rounded-full border bg-background text-muted-foreground hover:text-foreground items-center justify-center hidden group-hover:flex focus:flex">
                  {conv.unread > 0 ? <MailOpen className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Chat thread */}
      <div className={`${selectedId ? "flex" : "hidden md:flex"} flex-1 flex-col min-w-0 h-full`}>
        {!selectedId ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-8 bg-muted/30">
            <div className="w-20 h-20 rounded-full bg-green-100 dark:bg-green-950 flex items-center justify-center mb-5">
              <MessageSquare className="w-9 h-9 text-green-600 dark:text-green-400" />
            </div>
            <h2 className="font-semibold text-lg mb-1">Your WhatsApp chats</h2>
            <p className="text-sm text-muted-foreground max-w-xs">Pick a conversation on the left to read it and reply.</p>
          </div>
        ) : (
          <ChatPanel
            conversationId={selectedId}
            onActivity={fetchConversations}
            aside={(conv, reload) => panelOpen ? (
              <ContactPanel conv={conv} onClose={() => togglePanel(false)}
                onChanged={async () => { await Promise.all([reload(), fetchConversations()]); }} />
            ) : null}
            header={(conv, reload) => {
              const win = replyWindow(conv.messages, conv.lastInboundAt);
              return (
                <div className="px-3 md:px-4 py-2.5 border-b bg-card flex items-center gap-3">
                  <button onClick={closeChat} className="md:hidden p-1.5 -ml-1 rounded-full hover:bg-muted" aria-label="Back to chats">
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <Avatar seed={conv.waId} label={displayName(conv)} size={38} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{displayName(conv)}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {formatPhone(conv.phone)}
                      <span className={win.open ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400"}>
                        {" · "}{win.open ? `Reply window open, ${formatLeft(win.msLeft)}` : "Reply window closed"}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {conv.lead ? (
                      <Link href={`/crm/leads/${conv.lead.id}`}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium hover:bg-muted max-w-48">
                        <span className="truncate">{conv.lead.name}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 text-muted-foreground" />
                      </Link>
                    ) : (
                      <LinkLeadMenu phone={conv.phone} onPick={async (leadId) => {
                        await fetch(`/api/whatsapp/conversations/${conv.id}`, {
                          method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId }),
                        });
                        await Promise.all([reload(), fetchConversations()]);
                      }} />
                    )}
                    <button onClick={async () => { await setUnread(conv.id, true); closeChat(); }} title="Mark as unread" aria-label="Mark as unread"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground">
                      <EyeOff className="w-4 h-4" />
                    </button>
                    <button onClick={() => togglePanel(!panelOpen)} title={panelOpen ? "Hide customer details" : "Show customer details"} aria-label="Toggle customer details" aria-pressed={panelOpen}
                      className={`h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-muted ${panelOpen ? "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950" : "text-muted-foreground hover:text-foreground"}`}>
                      <PanelRight className="w-4 h-4" />
                    </button>
                    <a href={`tel:+${conv.phone.replace(/\D/g, "")}`} title="Call" aria-label="Call"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground">
                      <Phone className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              );
            }}
          />
        )}
      </div>
    </>
  );
}
