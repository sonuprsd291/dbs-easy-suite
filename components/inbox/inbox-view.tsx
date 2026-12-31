"use client";

import { w } from "@/lib/words";
import { useState, useEffect, useCallback, useDeferredValue, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, Phone, MessageSquare, ArrowLeft, ExternalLink, EyeOff, MailOpen, PanelRight, Trash2, CheckCircle2, RotateCcw, Megaphone, UserRound, UserPlus } from "lucide-react";
import { useTeam } from "@/components/auth/use-team";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { toast } from "@/lib/toast";
import { ConversationListSkeleton } from "@/components/ui/skeletons";
import { Sidebar } from "@/components/layout/sidebar";
import { LinkLeadMenu } from "./link-lead-menu";
import { ChatPanel } from "./chat-panel";
import { ContactPanel } from "./contact-panel";
import { SocialLeadDialog } from "./social-lead-dialog";
import { avatarColor, formatLeft, formatPhone, initial, listTime, replyWindow, type InboxLead } from "./chat-utils";
import { SelectField } from "@/components/ui/select-field";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { userHasApp } from "@/lib/apps";
import { CHANNELS, channelOf, type ChannelId } from "./channel-icons";
import { CommentsView } from "./comments-view";

interface Conversation {
  id: string;
  waId: string;
  phone: string;
  name: string | null;
  lastMsg: string | null;
  lastMsgAt: string | null;
  unread: number;
  status?: "open" | "closed";
  optedOut?: number;
  channel?: string;
  handle?: string | null;
  lead: InboxLead | null;
}

type Filter = "open" | "mine" | "unassigned" | "unread" | "closed";

const displayName = (c: { name: string | null; phone: string; handle?: string | null; channel?: string; lead?: InboxLead | null }) => c.name ?? c.lead?.name ?? (c.handle ? `@${c.handle}` : c.phone ? formatPhone(c.phone) : CHANNELS[channelOf(c)].label);

function Avatar({ seed, label, size = 40, channel }: { seed: string; label: string; size?: number; channel?: ChannelId | null }) {
  const ch = channel && channel !== "whatsapp" ? CHANNELS[channel] : null;
  return (
    <div className={`relative rounded-full flex items-center justify-center shrink-0 text-white font-medium ${avatarColor(seed)}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {initial(label.replace(/^@/, ""))}
      {ch && (
        <span title={ch.label} className={`absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full grid place-items-center ring-2 ring-card ${ch.tone}`}>
          <ch.Icon className="w-2.5 h-2.5" />
        </span>
      )}
    </div>
  );
}

/** kind "whatsapp": WhatsApp chats (+ broadcasts). kind "social": Instagram and Messenger chats, plus comments. */
export function InboxView({ kind = "whatsapp" }: { kind?: "whatsapp" | "social" }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const { features, whatsappEnabled, modules } = usePublicConfig();
  const router = useRouter();
  const socialOn = kind === "social" && !!features?.socialInbox;
  const [chan, setChan] = useState<"all" | ChannelId>("all");
  const [view, setView] = useState<"chats" | "comments">("chats");
  const [openComments, setOpenComments] = useState(0);
  useEffect(() => { if (new URLSearchParams(location.search).get("tab") === "comments") setView("comments"); }, []);
  useEffect(() => {
    if (!socialOn) return;
    const load = () => fetch("/api/social/comments?status=open", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setOpenComments(d.open ?? 0)).catch(() => {});
    load(); const t = setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => clearInterval(t);
  }, [socialOn, view]);
  const team = useTeam();
  const { user: me, isAdmin } = useCurrentUser();
  // Salespeople start on their own chats; admins and managers see everything open
  const defaulted = useRef(false);
  useEffect(() => { if (!me || defaulted.current) return; defaulted.current = true; if (!isAdmin && me.appRoles?.crm !== "manager") setFilter("mine"); }, [me, isAdmin]);
  const ownerName = (id?: string | null) => (id ? team.find((t) => t.id === id)?.name ?? null : null);
  // A chat on a branch lead with no single owner belongs to that branch's team, not to nobody
  const [branchNames, setBranchNames] = useState<Record<string, string>>({});
  useEffect(() => { fetch("/api/branches").then((r) => (r.ok ? r.json() : null)).then((d: { branches?: { id: string; name: string }[] } | null) => setBranchNames(Object.fromEntries((d?.branches ?? []).map((b) => [b.id, b.name])))).catch(() => {}); }, []);
  const teamOf = (c: Conversation) => (!c.lead?.assignedTo && c.lead?.branchId ? branchNames[c.lead.branchId] ?? null : null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [leadFormFor, setLeadFormFor] = useState<string | null>(null);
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

  // Polled every few seconds: only re-render the list when something actually changed
  const lastList = useRef("");
  const listVersion = useRef("");
  const fetchConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp/conversations", { cache: "no-store", headers: lastList.current ? { "x-list-version": listVersion.current } : {} });
      if (res.status === 204 || !res.ok) return;
      listVersion.current = res.headers.get("x-list-version") ?? "";
      const text = await res.text();
      if (text === lastList.current) return;
      lastList.current = text;
      setConversations(JSON.parse(text));
    } catch { /* offline: next poll retries */ } finally { setListLoading(false); }
  }, []);

  useEffect(() => {
    fetchConversations();
    const t = setInterval(() => { if (!document.hidden) fetchConversations(); }, 8000);
    const onVisible = () => { if (!document.hidden) fetchConversations(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [fetchConversations]);

  async function setUnread(id: string, unread: boolean) {
    lastList.current = "";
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
    lastList.current = "";
    setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unread: 0 } : c)));
  }

  const matches = useCallback((c: Conversation, f: Filter) => {
    const closed = c.status === "closed";
    if (f === "closed") return closed;
    if (closed) return false;
    if (f === "mine") return !!me && c.lead?.assignedTo === me.id;
    if (f === "unassigned") return !c.lead?.assignedTo && !(c.lead?.branchId && branchNames[c.lead.branchId]);
    if (f === "unread") return c.unread > 0;
    return true;
  }, [me, branchNames]);
  const deferredSearch = useDeferredValue(search);
  // Chats where a message (or a voice note's words) contains the search; the list itself only has each chat's last message
  const [inside, setInside] = useState<{ q: string; ids: Set<string> }>({ q: "", ids: new Set() });
  useEffect(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 3) return;
    let live = true;
    const t = setTimeout(() => { fetch(`/api/whatsapp/search?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j) setInside({ q, ids: new Set(j.ids) }); }).catch(() => {}); }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [search]);
  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return conversations.filter((c) =>
      (kind === "social" ? channelOf(c) !== "whatsapp" : channelOf(c) === "whatsapp") &&
      matches(c, filter) && (chan === "all" || channelOf(c) === chan) &&
      (!q || [c.name, c.phone, c.handle, c.lastMsg, c.lead?.name].some((v) => (v ?? "").toLowerCase().includes(q)) || (inside.q === q && inside.ids.has(c.id)))
    );
  }, [conversations, deferredSearch, filter, matches, chan, kind, inside]);
  const counts = useMemo(() => {
    const n: Record<Filter, number> = { open: 0, mine: 0, unassigned: 0, unread: 0, closed: 0 };
    for (const c of conversations) { if ((kind === "social") !== (channelOf(c) !== "whatsapp")) continue; for (const f of Object.keys(n) as Filter[]) if (matches(c, f)) n[f]++; }
    return n;
  }, [conversations, matches, kind]);
  const count = (f: Filter) => counts[f];
  // Long inboxes render in pages; scrolling to the end shows more
  const LIST_PAGE = 60;
  const [shown, setShown] = useState(LIST_PAGE);
  useEffect(() => { setShown(LIST_PAGE); }, [filter, search]);
  const moreRef = useRef<HTMLButtonElement>(null);
  const hiddenCount = Math.max(0, filtered.length - shown);
  useEffect(() => {
    const el = moreRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) setShown((n) => n + LIST_PAGE); }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hiddenCount, shown]);

  async function patchConv(id: string, body: Record<string, unknown>) {
    const r = await fetch(`/api/whatsapp/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    await fetchConversations();
    return !!r?.ok;
  }
  async function assign(conv: { id: string; lead: InboxLead | null }, userId: string) {
    if (!conv.lead) return;
    const r = await fetch(`/api/leads/${conv.lead.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignedTo: userId || null }) }).catch(() => null);
    if (r?.ok) toast(userId ? (userId === me?.id ? "Assigned to you" : `Assigned to ${ownerName(userId) ?? "teammate"}`) : "Unassigned");
    else toast("Couldn't change the owner");
    await fetchConversations();
  }

  const channelsUsed = useMemo(() => new Set(conversations.map((c) => channelOf(c)).filter((c) => c !== "whatsapp")), [conversations]);
  const viewTabs = socialOn ? (
    <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5 text-xs font-medium" role="tablist" aria-label="Inbox view">
      {([["chats", "Chats"], ["comments", "Comments"]] as const).map(([k, label]) => (
        <button key={k} role="tab" aria-selected={view === k} onClick={() => { setView(k); setSelectedId(null); try { history.replaceState(null, "", k === "comments" ? `${location.pathname}?tab=comments` : location.pathname); } catch {} }}
          className={`h-7 rounded-md transition-colors ${view === k ? "bg-card shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
          {label}{k === "comments" && openComments > 0 && <span className="ml-1.5 inline-flex min-w-4 h-4 px-1 rounded-full bg-pink-500 text-white text-[10px] items-center justify-center tabular-nums">{openComments}</span>}
        </button>
      ))}
    </div>
  ) : null;

  // Phones: one switch for every inbox (WhatsApp, Instagram & Facebook, comments) under the single Inbox tab
  const both = whatsappEnabled && !!features?.socialInbox;
  const src = kind === "whatsapp" ? "wa" : view === "comments" ? "comments" : "dm";
  const phoneSwitch = both ? (
    <div className="md:hidden grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1 text-[13px] font-semibold" role="tablist" aria-label="Inbox">
      {([["wa", "WhatsApp", 0], ["dm", "Insta & FB", 0], ["comments", "Comments", openComments]] as const).map(([k, label, n]) => (
        <button key={k} role="tab" aria-selected={src === k} onClick={() => {
          if (k === src) return;
          if (k === "wa") router.push("/crm/inbox");
          else if (kind === "whatsapp") router.push(k === "comments" ? "/crm/social?tab=comments" : "/crm/social");
          else { setView(k === "comments" ? "comments" : "chats"); setSelectedId(null); try { history.replaceState(null, "", k === "comments" ? `${location.pathname}?tab=comments` : location.pathname); } catch {} }
        }} className={`m-press h-9 rounded-xl transition-colors ${src === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
          {label}{n > 0 && <span className="ml-1 inline-flex min-w-4 h-4 px-1 rounded-full bg-pink-500 text-white text-[10px] items-center justify-center tabular-nums">{n}</span>}
        </button>
      ))}
    </div>
  ) : null;
  const desktopTabs = viewTabs && phoneSwitch ? <div className="max-md:hidden">{viewTabs}</div> : viewTabs;

  if (view === "comments" && socialOn) return (<><Sidebar /><CommentsView tabs={<>{phoneSwitch}{desktopTabs}</>} onChanged={(n) => setOpenComments(n)} /></>);

  return (
    <>
      <Sidebar />

      {/* Conversation list */}
      <div className={`${selectedId ? "hidden md:flex" : "flex"} w-full md:w-80 lg:w-96 shrink-0 border-r flex-col h-full bg-card`}>
        <div className="px-4 pt-4 pb-3 space-y-3 border-b">
          <div className="flex items-center gap-2">
            <h1 className="font-semibold text-lg mr-auto max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">{phoneSwitch ? <><span className="md:hidden">Inbox</span><span className="max-md:hidden">{kind === "social" ? "Social inbox" : "WhatsApp"}</span></> : kind === "social" ? "Social inbox" : "WhatsApp"}</h1>
            {(isAdmin || me?.appRoles?.crm === "manager") && whatsappEnabled && (kind === "whatsapp" || phoneSwitch) && (
              <Link href={modules.includes("whatsapp") && userHasApp(me, "whatsapp") ? "/whatsapp/broadcasts" : "/crm/broadcasts"} aria-label="Broadcasts" title="Broadcasts" className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium hover:bg-muted max-md:size-10 max-md:p-0 max-md:justify-center max-md:rounded-full max-md:bg-card max-md:border-border/50 max-md:shadow-[0_1px_2px_rgba(15,23,42,.08)] ${kind === "social" ? "md:hidden" : ""}`}>
                <Megaphone className="w-3.5 h-3.5 max-md:w-[18px] max-md:h-[18px]" /> <span className="max-md:hidden">Broadcasts</span>
              </Link>
            )}
          </div>
          {phoneSwitch}
          {desktopTabs}
          <div className="relative">
            <Search className="absolute left-3 top-2.5 max-md:top-3.5 w-4 h-4 text-muted-foreground pointer-events-none" />
            <input
              className="w-full h-9 max-md:h-11 max-md:rounded-2xl max-md:text-[15px] pl-9 pr-3 rounded-full bg-muted text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder={kind === "social" ? "Search name, @handle or message" : "Search name, number or message"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 pb-0.5 [scrollbar-width:none]" role="tablist" aria-label="Show chats">
            {([["open", "Open"], ["mine", "Mine"], ["unassigned", "Unassigned"], ["unread", "Unread"], ["closed", "Closed"]] as const).map(([k, label]) => {
              const n = k === "closed" ? 0 : count(k);
              return (
                <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
                  className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium border transition-colors max-md:h-8 max-md:px-3.5 max-md:text-[13px] max-md:font-semibold ${filter === k ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:bg-muted"}`}>
                  {label}{n ? <span className="ml-1 opacity-70 tabular-nums">{n}</span> : null}
                </button>
              );
            })}
          </div>
          {kind === "social" && channelsUsed.size > 1 && (
            <div className="flex gap-1.5" role="radiogroup" aria-label="Channel">
              {(["all", "instagram", "messenger"] as const).filter((k) => k === "all" || channelsUsed.has(k)).map((k) => {
                const C = k === "all" ? null : CHANNELS[k];
                return (
                  <button key={k} role="radio" aria-checked={chan === k} onClick={() => setChan(k)} title={C?.label ?? "All channels"}
                    className={`h-7 inline-flex items-center gap-1.5 rounded-lg border px-2 text-xs transition-colors ${chan === k ? "border-foreground/60 bg-muted font-medium" : "text-muted-foreground hover:bg-muted"}`}>
                    {C ? <><C.Icon className="w-3.5 h-3.5" /><span className="hidden sm:inline">{C.label}</span></> : "All"}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {listLoading ? (
            <ConversationListSkeleton />
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center px-6 py-16">
              <MessageSquare className="w-8 h-8 text-muted-foreground mb-3 opacity-50" />
              <p className="text-sm font-medium">{conversations.length === 0 ? "No conversations yet" : search ? "Nothing matches" : ({ open: "No open chats", mine: "No chats assigned to you", unassigned: "Every chat has an owner", unread: "You're all caught up", closed: "No closed chats" } as const)[filter]}</p>
              <p className="text-xs text-muted-foreground mt-1">
                {conversations.length === 0 || (kind === "social" && channelsUsed.size <= 1 && !channelsUsed.has("instagram") && !channelsUsed.has("messenger")) ? (kind === "social" ? "When someone messages you on Instagram or Messenger, the chat appears here." : "When a customer messages your WhatsApp number, the chat appears here.") : search ? "Try a different search or filter." : filter === "closed" ? "Close a chat once it's handled; it reopens when the customer writes again." : ""}
              </p>
            </div>
          ) : (
            <>{filtered.slice(0, shown).map((conv) => {
              const name = displayName(conv);
              const active = selectedId === conv.id;
              return (
                <div key={conv.id} className="group relative">
                <button onClick={() => openConversation(conv)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors border-b border-border/40 ${active ? "bg-accent" : "hover:bg-muted/60"}`}>
                  <Avatar seed={conv.waId} label={name} channel={channelOf(conv)} />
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
                    <span className="flex items-center gap-2 mt-0.5 min-w-0">
                      {conv.lead && <span className="text-[11px] text-indigo-600 dark:text-indigo-400 truncate">● {conv.lead.name}</span>}
                      <span className={`text-[11px] shrink-0 ml-auto inline-flex items-center gap-1 ${conv.lead?.assignedTo || teamOf(conv) ? "text-muted-foreground" : "text-amber-600 dark:text-amber-400"}`}>
                        <UserRound className="w-3 h-3" />{conv.lead?.assignedTo ? (conv.lead.assignedTo === me?.id ? "You" : ownerName(conv.lead.assignedTo)?.split(" ")[0] ?? "Owner") : teamOf(conv) ? `${teamOf(conv)} team` : "Unassigned"}
                      </span>
                    </span>
                  </div>
                </button>
                <button onClick={() => setUnread(conv.id, conv.unread === 0)}
                  title={conv.unread > 0 ? "Mark as read" : "Mark as unread"} aria-label={conv.unread > 0 ? "Mark as read" : "Mark as unread"}
                  className="absolute right-3 top-9 h-6 w-6 rounded-full border bg-background text-muted-foreground hover:text-foreground items-center justify-center hidden group-hover:flex focus:flex">
                  {conv.unread > 0 ? <MailOpen className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                </div>
              );
            })}
            {hiddenCount > 0 && (
              <button ref={moreRef} onClick={() => setShown((n) => n + LIST_PAGE)} className="w-full py-3 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60">
                Show more · {hiddenCount} older chat{hiddenCount === 1 ? "" : "s"}
              </button>
            )}
            </>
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
            <h2 className="font-semibold text-lg mb-1">{kind === "social" ? "Your Instagram & Messenger chats" : "Your WhatsApp chats"}</h2>
            <p className="text-sm text-muted-foreground max-w-xs">Pick a conversation on the left to read it and reply.</p>
          </div>
        ) : (
          <ChatPanel
            conversationId={selectedId}
            onActivity={fetchConversations}
            aside={(conv, reload) => panelOpen ? (
              <ContactPanel key={`${conv.id}:${conv.lead?.assignedTo ?? ""}`} conv={conv} onClose={() => togglePanel(false)}
                onChanged={async () => { await Promise.all([reload(), fetchConversations()]); }} />
            ) : null}
            header={(conv, reload) => {
              const win = replyWindow(conv.messages, conv.lastInboundAt);
              return (
                <div className="px-3 md:px-4 py-2.5 border-b bg-card flex items-center gap-3">
                  <button onClick={closeChat} className="md:hidden p-1.5 -ml-1 rounded-full hover:bg-muted" aria-label="Back to chats">
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <Avatar seed={conv.waId} label={displayName(conv)} size={38} channel={channelOf(conv)} />
                  <div className="flex-1 min-w-20">
                    <p className="text-sm font-semibold truncate">{displayName(conv)}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {channelOf(conv) === "whatsapp" ? formatPhone(conv.phone) : `${conv.handle ? `@${conv.handle} · ` : ""}${CHANNELS[channelOf(conv)].label}`}
                      <span className={win.open ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400"}>
                        {" · "}{win.open ? `Reply window open, ${formatLeft(win.msLeft)}` : "Reply window closed"}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {conv.lead ? (
                      <Link href={`/crm/leads/${conv.lead.id}`} title={w("Open lead")}
                        className={`${panelOpen ? "hidden" : "inline-flex"} items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium hover:bg-muted max-w-28 xl:max-w-40`}>
                        <span className="truncate">{conv.lead.name}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 text-muted-foreground" />
                      </Link>
                    ) : (
                      <>
                        {channelOf(conv) !== "whatsapp" && (
                          <button onClick={() => setLeadFormFor(conv.id)} title="Create a lead from this chat"
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium hover:bg-muted">
                            <UserPlus className="w-3.5 h-3.5" /> <span className="hidden xl:inline">Create lead</span>
                          </button>
                        )}
                        <LinkLeadMenu phone={conv.phone} onPick={async (leadId) => {
                          await fetch(`/api/whatsapp/conversations/${conv.id}`, {
                            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId }),
                          });
                          await Promise.all([reload(), fetchConversations()]);
                        }} />
                      </>
                    )}
                    {leadFormFor === conv.id && channelOf(conv) !== "whatsapp" && (
                      <SocialLeadDialog
                        defaults={{
                          name: displayName(conv), source: channelOf(conv) === "instagram" ? "instagram" : "facebook", medium: "dm",
                          note: [conv.handle ? `Instagram: @${conv.handle}` : "", [...conv.messages].reverse().find((m) => m.direction === "inbound" && m.body)?.body?.slice(0, 500) ?? ""].filter(Boolean).join("\n"),
                        }}
                        onClose={() => setLeadFormFor(null)}
                        link={{ conversationId: conv.id }}
                        onDone={async (leadId, created) => {
                          if (created) { setLeadFormFor(null); toast("Lead created"); await Promise.all([reload(), fetchConversations()]); return; }
                          const r = await fetch(`/api/whatsapp/conversations/${conv.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId }) }).catch(() => null);
                          if (!r?.ok) { toast("Couldn't link the chat to the lead"); return; }
                          setLeadFormFor(null); toast("Linked to the lead");
                          await Promise.all([reload(), fetchConversations()]);
                        }} />
                    )}
                    {conv.lead && (
                      <label className={`${panelOpen ? "hidden" : "hidden xl:inline-flex"} items-center gap-1 h-8 pl-2 pr-1 rounded-lg border text-xs hover:bg-muted`} title="Who handles this chat">
                        <UserRound className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <SelectField aria-label="Assign chat" className="bg-transparent text-xs font-medium max-w-24 focus:outline-none cursor-pointer"
                          value={conv.lead.assignedTo ?? ""} onChange={async (e) => { await assign(conv, e.target.value); await reload(); }}>
                          <option value="">Unassigned</option>
                          {team.map((t) => <option key={t.id} value={t.id}>{t.id === me?.id ? `${t.name} (you)` : t.name}</option>)}
                        </SelectField>
                      </label>
                    )}
                    {conv.status === "closed" ? (
                      <button onClick={async () => { if (await patchConv(conv.id, { status: "open" })) toast("Chat reopened"); await reload(); }}
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium hover:bg-muted" title="Reopen this chat" aria-label="Reopen chat">
                        <RotateCcw className="w-3.5 h-3.5" /> <span className="hidden 2xl:inline">Reopen</span>
                      </button>
                    ) : (
                      <button onClick={async () => { if (await patchConv(conv.id, { status: "closed" })) toast("Chat closed. It reopens if they write again."); await reload(); }}
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium hover:bg-muted text-green-700 dark:text-green-400" title="Close: mark as handled" aria-label="Close chat">
                        <CheckCircle2 className="w-3.5 h-3.5" /> <span className="hidden 2xl:inline">Close</span>
                      </button>
                    )}
                    <button onClick={async () => { await setUnread(conv.id, true); closeChat(); }} title="Mark as unread" aria-label="Mark as unread"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground">
                      <EyeOff className="w-4 h-4" />
                    </button>
                    <button onClick={() => togglePanel(!panelOpen)} title={panelOpen ? "Hide customer details" : "Show customer details"} aria-label="Toggle customer details" aria-pressed={panelOpen}
                      className={`h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-muted ${panelOpen ? "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950" : "text-muted-foreground hover:text-foreground"}`}>
                      <PanelRight className="w-4 h-4" />
                    </button>
                    {channelOf(conv) === "whatsapp" && <a href={`tel:+${conv.phone.replace(/\D/g, "")}`} title="Call" aria-label="Call"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground">
                      <Phone className="w-4 h-4" />
                    </a>}
                    {isAdmin && (confirmDel === conv.id ? (
                      <span className="inline-flex items-center gap-1 text-xs">
                        <span className="hidden sm:inline text-muted-foreground">Delete chat?</span>
                        <button onClick={async () => {
                          const r = await fetch(`/api/whatsapp/conversations/${conv.id}`, { method: "DELETE" }).catch(() => null);
                          setConfirmDel(null);
                          if (!r?.ok) { toast("Couldn't delete the chat"); return; }
                          toast("Chat deleted"); closeChat(); await fetchConversations();
                        }} className="h-8 px-2.5 rounded-lg bg-red-600 text-white font-medium">Delete</button>
                        <button onClick={() => setConfirmDel(null)} className="h-8 px-2.5 rounded-lg border font-medium hover:bg-muted">Keep</button>
                      </span>
                    ) : (
                      <button onClick={() => setConfirmDel(conv.id)} title="Delete chat (removes its messages from the CRM)" aria-label="Delete chat"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-red-600">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ))}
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
