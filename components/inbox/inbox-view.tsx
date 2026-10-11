"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Search, Send, Phone, MoreHorizontal, MessageSquare, User, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sidebar } from "@/components/layout/sidebar";

interface Lead {
  id: string;
  name: string;
  company: string | null;
}

interface Conversation {
  id: string;
  waId: string;
  phone: string;
  name: string | null;
  lastMsg: string | null;
  lastMsgAt: string | null;
  unread: number;
  lead: Lead | null;
}

interface Message {
  id: string;
  direction: "inbound" | "outbound";
  type: string;
  body: string | null;
  status: string;
  createdAt: string;
}

interface ConvDetail extends Conversation {
  messages: Message[];
}

function timeAgo(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = Date.now();
  const diff = now - d.getTime();
  if (diff < 60000) return "just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

export function InboxView() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<ConvDetail | null>(null);
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const fetchConversations = useCallback(async () => {
    const res = await fetch("/api/whatsapp/conversations");
    const data = await res.json();
    setConversations(data);
  }, []);

  useEffect(() => {
    fetchConversations();
    const t = setInterval(fetchConversations, 5000);
    return () => clearInterval(t);
  }, [fetchConversations]);

  async function openConversation(conv: Conversation) {
    const res = await fetch(`/api/whatsapp/conversations/${conv.id}`);
    const data = await res.json();
    setSelected(data);
    setConversations((prev) =>
      prev.map((c) => (c.id === conv.id ? { ...c, unread: 0 } : c))
    );
  }

  // Poll for new messages in active conversation
  useEffect(() => {
    if (!selected) return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/whatsapp/conversations/${selected.id}`);
      const data = await res.json();
      setSelected(data);
    }, 3000);
    return () => clearInterval(t);
  }, [selected?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [selected?.messages?.length]);

  async function sendMessage() {
    if (!text.trim() || !selected || sending) return;
    setSending(true);
    const body = text.trim();
    setText("");
    try {
      const sent = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: selected.id, text: body }),
      });
      if (!sent.ok) {
        const data = await sent.json().catch(() => ({}));
        if (data.error) alert(`Message not delivered: ${data.error}`);
      }
      // Refresh
      const res = await fetch(`/api/whatsapp/conversations/${selected.id}`);
      const data = await res.json();
      setSelected(data);
    } finally {
      setSending(false);
    }
  }

  const filtered = conversations.filter(
    (c) =>
      !search ||
      (c.name ?? c.phone).toLowerCase().includes(search.toLowerCase()) ||
      c.phone.includes(search)
  );

  return (
    <>
      <Sidebar />

      {/* Conversation list */}
      <div className="w-80 shrink-0 border-r flex flex-col h-full">
        <div className="p-4 border-b">
          <h1 className="font-semibold text-base mb-3">WhatsApp Inbox</h1>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              className="pl-8 h-8 text-sm"
              placeholder="Search conversations…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center px-6 py-12">
              <MessageSquare className="w-8 h-8 text-muted-foreground mb-3 opacity-50" />
              <p className="text-sm font-medium">No conversations yet</p>
              <p className="text-xs text-muted-foreground mt-1">
                Messages from WhatsApp will appear here
              </p>
            </div>
          )}

          {filtered.map((conv) => (
            <button
              key={conv.id}
              onClick={() => openConversation(conv)}
              className={`w-full flex items-start gap-3 px-4 py-3 hover:bg-accent text-left transition-colors border-b border-border/50 ${
                selected?.id === conv.id ? "bg-accent" : ""
              }`}
            >
              {/* Avatar */}
              <div className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center shrink-0 mt-0.5">
                <span className="text-sm font-medium text-indigo-700 dark:text-indigo-300">
                  {(conv.name ?? conv.phone).charAt(0).toUpperCase()}
                </span>
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-sm font-medium truncate">
                    {conv.name ?? conv.phone}
                  </span>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {timeAgo(conv.lastMsgAt)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 mt-0.5">
                  <span className="text-xs text-muted-foreground truncate">
                    {conv.lastMsg ?? "No messages yet"}
                  </span>
                  {conv.unread > 0 && (
                    <span className="shrink-0 min-w-[18px] h-[18px] rounded-full bg-green-500 text-white text-[10px] font-medium flex items-center justify-center px-1">
                      {conv.unread}
                    </span>
                  )}
                </div>
                {conv.lead && (
                  <span className="text-[10px] text-indigo-600 dark:text-indigo-400 mt-0.5 block">
                    {conv.lead.name}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Chat thread */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {!selected ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <div className="w-16 h-16 rounded-2xl bg-green-50 dark:bg-green-950 flex items-center justify-center mb-4">
              <MessageSquare className="w-8 h-8 text-green-600 dark:text-green-400" />
            </div>
            <h2 className="font-semibold text-base mb-1">Select a conversation</h2>
            <p className="text-sm text-muted-foreground">
              Choose a conversation from the left to start messaging
            </p>
          </div>
        ) : (
          <>
            {/* Thread header */}
            <div className="px-4 py-3 border-b flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center">
                <span className="text-sm font-medium text-indigo-700 dark:text-indigo-300">
                  {(selected.name ?? selected.phone).charAt(0).toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{selected.name ?? selected.phone}</p>
                <p className="text-xs text-muted-foreground">{selected.phone}</p>
              </div>
              <div className="flex items-center gap-1">
                {selected.lead ? (
                  <span className="text-xs bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-1 rounded-full flex items-center gap-1">
                    <User className="w-3 h-3" />
                    {selected.lead.name}
                  </span>
                ) : (
                  <Button variant="ghost" size="sm" className="h-7 text-xs gap-1">
                    <Link2 className="w-3 h-3" />
                    Link Lead
                  </Button>
                )}
                <Button variant="ghost" size="icon" className="h-7 w-7">
                  <Phone className="w-3.5 h-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="h-7 w-7">
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {selected.messages.length === 0 && (
                <p className="text-center text-sm text-muted-foreground py-8">
                  No messages yet. Start the conversation below.
                </p>
              )}
              {selected.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.direction === "outbound" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[70%] rounded-2xl px-3.5 py-2 text-sm ${
                      msg.direction === "outbound"
                        ? "bg-green-500 text-white rounded-br-sm"
                        : "bg-accent rounded-bl-sm"
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{msg.body ?? "(media)"}</p>
                    <div
                      className={`flex items-center justify-end gap-1 mt-0.5 ${
                        msg.direction === "outbound" ? "text-green-100" : "text-muted-foreground"
                      }`}
                    >
                      <span className="text-[10px]">{formatTime(msg.createdAt)}</span>
                      {msg.direction === "outbound" && (
                        <span className="text-[10px]">
                          {msg.status === "read" ? "✓✓" : msg.status === "delivered" ? "✓✓" : "✓"}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              <div ref={bottomRef} />
            </div>

            {/* Compose */}
            <div className="px-4 py-3 border-t">
              <div className="flex items-end gap-2">
                <div className="flex-1 relative">
                  <textarea
                    className="w-full resize-none rounded-xl border bg-background px-3.5 py-2.5 text-sm min-h-[42px] max-h-32 focus:outline-none focus:ring-2 focus:ring-ring"
                    placeholder="Type a message…"
                    value={text}
                    rows={1}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendMessage();
                      }
                    }}
                  />
                </div>
                <Button
                  size="icon"
                  className="h-10 w-10 rounded-xl bg-green-500 hover:bg-green-600 shrink-0"
                  onClick={sendMessage}
                  disabled={!text.trim() || sending}
                >
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
