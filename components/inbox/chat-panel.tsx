"use client";

import { ChatSkeleton } from "@/components/ui/skeletons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { TemplatePicker, fillTemplate } from "@/components/leads/template-picker";
import { WaTemplateFields, type WaTpl } from "@/components/leads/wa-template-fields";
import {
  AlertCircle, Check, CheckCheck, ChevronDown, Clock, Copy, Download, FileText, Loader2, Paperclip, Reply, Send, Trash2, X,
} from "lucide-react";
import {
  clockTime, dayKey, dayLabel, formatSize, messageText, replyWindow, type InboxLead, type InboxMessage,
} from "./chat-utils";

export interface ChatConversation {
  id: string;
  waId: string;
  phone: string;
  name: string | null;
  lastMsg: string | null;
  lastMsgAt: string | null;
  unread: number;
  lead: InboxLead | null;
  messages: InboxMessage[];
  hasMore?: boolean;
  lastInboundAt?: string | null;
}

const MAX_MB = 16;

function Ticks({ status }: { status: string }) {
  if (status === "failed") return <AlertCircle className="w-3.5 h-3.5 text-red-500" aria-label="Not delivered" />;
  if (status === "read") return <CheckCheck className="w-3.5 h-3.5 text-sky-500" aria-label="Read" />;
  if (status === "delivered") return <CheckCheck className="w-3.5 h-3.5 text-muted-foreground" aria-label="Delivered" />;
  return <Check className="w-3.5 h-3.5 text-muted-foreground" aria-label="Sent" />;
}

/**
 * A full WhatsApp thread: messages (with photos, video, voice notes and files) plus the composer.
 * Used by the inbox and by the lead page. `header` renders above the messages.
 */
export function ChatPanel({
  conversationId, header, aside, onActivity, compact,
}: {
  conversationId: string;
  header?: (conv: ChatConversation, reload: () => Promise<void>) => React.ReactNode;
  /** Rendered to the right of the thread (e.g. the customer details panel) */
  aside?: (conv: ChatConversation, reload: () => Promise<void>) => React.ReactNode;
  onActivity?: () => void;
  compact?: boolean;
}) {
  const [conv, setConv] = useState<ChatConversation | null>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [, setLimit] = useState(60);
  const limitRef = useRef(60);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const activeId = useRef(conversationId);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const onActivityRef = useRef(onActivity);
  useEffect(() => { onActivityRef.current = onActivity; });
  const [replyTo, setReplyTo] = useState<InboxMessage | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (peek = false) => {
    const id = activeId.current;
    const url = `/api/whatsapp/conversations/${id}?limit=${limitRef.current}`;
    const res = await fetch(peek ? `${url}&peek=1` : url, { cache: "no-store" }).catch(() => null);
    if (!res || !res.ok || activeId.current !== id) return;
    const data: ChatConversation = await res.json();
    // a peek leaves unread chats unread; mark it read only while this chat is on screen
    if (peek && data.unread > 0 && !document.hidden) fetch(url, { cache: "no-store" }).then(() => onActivityRef.current?.()).catch(() => {});
    setConv((prev) => {
      if (!prev || prev.id !== data.id) return data;
      const a = prev.messages, b = data.messages;
      const same = a.length === b.length && a.every((m, i) => m.id === b[i].id && m.status === b[i].status && m.mediaState === b[i].mediaState);
      return same && prev.lead?.id === data.lead?.id ? prev : data;
    });
  }, []);

  useEffect(() => {
    activeId.current = conversationId;
    stickRef.current = true;
    limitRef.current = 60; setLimit(60);
    setConv(null); setText(""); setFile(null); setError(""); setReplyTo(null);
    load();
    // refresh quickly while the tab is visible; stay quiet in the background
    const t = setInterval(() => { if (!document.hidden) load(true); }, 4000);
    const onVisible = () => { if (!document.hidden) load(true); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { activeId.current = ""; clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [conversationId, load]);

  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 60000); return () => clearInterval(t); }, []);

  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [conv?.messages?.length, conv?.id]);

  // media loads after the first paint and changes the height; keep the bottom in view
  async function loadEarlier() {
    const el = scrollRef.current;
    const prev = el?.scrollHeight ?? 0;
    stickRef.current = false;
    limitRef.current += 60; setLimit(limitRef.current);
    await load();
    requestAnimationFrame(() => { if (el) el.scrollTop += el.scrollHeight - prev; });
  }

  function onMediaLoad() {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }

  function onScroll() {
    const el = scrollRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  function pickFile(f: File | null | undefined) {
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) { setError(`${f.name} is larger than ${MAX_MB} MB`); return; }
    setError(""); setFile(f);
  }

  const [tplOpen, setTplOpen] = useState(false);
  const [tpl, setTpl] = useState<WaTpl>({ name: "", language: "en", params: [] });
  async function sendTemplate() {
    if (!conv || sending || !tpl.name) return;
    const who = { name: conv.lead?.name ?? conv.name ?? "", company: conv.lead?.company, phone: conv.phone };
    setSending(true); setError("");
    stickRef.current = true;
    try {
      const res = await fetch("/api/whatsapp/send", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: conv.id, template: { ...tpl, params: tpl.params.map((p) => fillTemplate(p, who)) } }),
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error || "Template not delivered");
      else { setTplOpen(false); setTpl({ name: "", language: "en", params: [] }); }
      await load();
      onActivity?.();
    } catch { setError("Could not reach the server"); }
    finally { setSending(false); }
  }

  async function send() {
    if (!conv || sending || (!text.trim() && !file)) return;
    const body = text.trim();
    const f = file;
    const reply = replyTo;
    setSending(true); setError(""); setText(""); setFile(null); setReplyTo(null);
    if (taRef.current) taRef.current.style.height = "auto";
    stickRef.current = true;
    try {
      let res: Response;
      if (f) {
        const fd = new FormData();
        fd.append("conversationId", conv.id);
        fd.append("file", f);
        if (body) fd.append("caption", body);
        if (reply?.waMessageId) fd.append("replyToWaId", reply.waMessageId);
        res = await fetch("/api/whatsapp/send", { method: "POST", body: fd });
      } else {
        res = await fetch("/api/whatsapp/send", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId: conv.id, text: body, replyToWaId: reply?.waMessageId ?? undefined }),
        });
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Message not delivered");
        setText(body); setFile(f); setReplyTo(reply); // keep the draft so nothing is lost
      }
      await load();
      onActivity?.();
    } catch {
      setError("Could not reach the server");
      setText(body); setFile(f); setReplyTo(reply);
    } finally { setSending(false); }
  }

  const thread = useMemo(() => {
    if (!conv) return [];
    const out: ({ kind: "day"; key: string; label: string } | { kind: "msg"; msg: InboxMessage; first: boolean })[] = [];
    let lastDay = "", lastDir = "";
    for (const m of conv.messages) {
      const k = dayKey(m.createdAt);
      if (k !== lastDay) { out.push({ kind: "day", key: k, label: dayLabel(m.createdAt) }); lastDay = k; lastDir = ""; }
      out.push({ kind: "msg", msg: m, first: m.direction !== lastDir });
      lastDir = m.direction;
    }
    return out;
  }, [conv]);

  const win = conv ? replyWindow(conv.messages, conv.lastInboundAt) : null;

  if (!conv) {
    return <div className="flex-1 flex flex-col min-h-0 bg-[#efeae2] dark:bg-[#0b141a]"><ChatSkeleton /></div>;
  }

  return (
    <div className="flex flex-1 min-h-0 min-w-0">
    <div
      className="flex-1 flex flex-col min-h-0 min-w-0 relative"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files?.[0]); }}
    >
      {header?.(conv, load)}

      <div ref={scrollRef} onScroll={onScroll}
        className="flex-1 overflow-y-auto px-3 md:px-8 py-4 bg-[#efeae2] dark:bg-[#0b141a] [background-image:radial-gradient(rgba(0,0,0,0.045)_1px,transparent_1px)] dark:[background-image:radial-gradient(rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:18px_18px]">
        {conv.hasMore && (
          <div className="flex justify-center pb-3">
            <button onClick={loadEarlier} className="px-3 py-1 rounded-full bg-background/90 border text-xs text-muted-foreground hover:text-foreground shadow-sm">
              Load earlier messages
            </button>
          </div>
        )}
        {conv.messages.length === 0 && <p className="text-center text-sm text-muted-foreground py-8">No messages yet.</p>}
        <div className={`${compact ? "" : "max-w-3xl"} mx-auto flex flex-col`}>
          {thread.map((item) =>
            item.kind === "day" ? (
              <div key={`d-${item.key}`} className="flex justify-center my-3">
                <span className="text-[11px] font-medium px-3 py-1 rounded-lg bg-white/90 dark:bg-[#182229] text-muted-foreground shadow-sm">{item.label}</span>
              </div>
            ) : (
              <Bubble key={item.msg.id} msg={item.msg} first={item.first} onOpenImage={setLightbox} onMediaLoad={onMediaLoad}
                quoted={item.msg.replyToWaId ? conv.messages.find((m) => m.waMessageId === item.msg.replyToWaId) ?? null : undefined}
                who={conv.lead?.name ?? conv.name ?? "Customer"}
                onReply={() => { setReplyTo(item.msg); taRef.current?.focus(); }}
                onDelete={async () => {
                  const r = await fetch(`/api/whatsapp/messages/${item.msg.id}`, { method: "DELETE" }).catch(() => null);
                  if (r?.ok) { if (replyTo?.id === item.msg.id) setReplyTo(null); await load(); onActivity?.(); } else setError("Could not delete the message");
                }} />
            )
          )}
        </div>
      </div>

      {dragging && (
        <div className="absolute inset-0 z-20 bg-indigo-500/10 border-2 border-dashed border-indigo-500 flex items-center justify-center pointer-events-none">
          <span className="px-4 py-2 rounded-lg bg-card shadow text-sm font-medium">Drop to attach</span>
        </div>
      )}

      <div className="border-t bg-card px-3 md:px-4 py-3 shrink-0">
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
            {error && (
              <div role="alert" className="flex items-start gap-2 mb-2 text-xs rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-3 py-2">
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> <span className="min-w-0 break-words">{error}</span>
              </div>
            )}
            {file && (
              <div className="flex items-center gap-3 mb-2 rounded-xl border bg-muted/40 p-2 pr-3">
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview} alt="" className="w-12 h-12 rounded-lg object-cover" />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center"><FileText className="w-5 h-5 text-muted-foreground" /></div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{file.name}</p>
                  <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
                </div>
                <button onClick={() => setFile(null)} aria-label="Remove attachment" className="p-1 rounded-full hover:bg-muted text-muted-foreground">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            {tplOpen && (
              <div className="mb-2 rounded-xl border bg-card p-3 space-y-2">
                <p className="text-xs font-medium">Send an approved template <span className="text-muted-foreground font-normal">· works even after the 24-hour window</span></p>
                <WaTemplateFields field="w-full rounded-md border bg-background px-2 py-1.5 text-sm" value={tpl} onChange={setTpl} />
                <div className="flex gap-2">
                  <button onClick={sendTemplate} disabled={!tpl.name || sending} className="rounded-lg bg-green-600 text-white px-3 py-1.5 text-sm font-medium disabled:opacity-50">{sending ? "Sending…" : "Send template"}</button>
                  <button onClick={() => setTplOpen(false)} className="rounded-lg border px-3 py-1.5 text-sm hover:bg-muted">Cancel</button>
                </div>
              </div>
            )}
            <div className="mb-1.5 pl-1 flex items-center gap-2 flex-wrap">
              <button type="button" onClick={() => setTplOpen((o) => !o)} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted">
                <FileText className="w-3.5 h-3.5" /> Send template
              </button>
              <TemplatePicker channel="whatsapp" lead={{ name: conv?.lead?.name ?? conv?.name ?? "", company: conv?.lead?.company, phone: conv?.phone }}
                onPick={(t) => { setText(t.body); setTimeout(() => taRef.current?.focus(), 0); }} />
            </div>
            {replyTo && (
              <div className="flex items-start gap-2 mb-2 rounded-lg border-l-4 border-green-500 bg-muted/60 pl-3 pr-1.5 py-1.5 text-xs">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-green-700 dark:text-green-400">{replyTo.direction === "outbound" ? "You" : conv.lead?.name ?? conv.name ?? "Customer"}</p>
                  <p className="truncate text-muted-foreground">{messageText(replyTo)}</p>
                </div>
                <button onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="p-1 rounded hover:bg-muted"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <input ref={fileRef} type="file" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
              <button onClick={() => fileRef.current?.click()} aria-label="Attach a file" title="Attach a photo, video, voice note or document"
                className="h-10 w-10 rounded-full flex items-center justify-center shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground">
                <Paperclip className="w-5 h-5" />
              </button>
              <textarea
                ref={taRef}
                className="flex-1 resize-none rounded-2xl border bg-background px-4 py-2.5 text-sm max-h-36 focus:outline-none focus:ring-2 focus:ring-green-500"
                placeholder={file ? "Add a caption" : "Type a message"}
                value={text}
                rows={1}
                onChange={(e) => {
                  setText(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 144)}px`;
                }}
                onPaste={(e) => {
                  const img = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
                  if (img) { e.preventDefault(); pickFile(img); }
                }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              />
              <button onClick={send} disabled={(!text.trim() && !file) || sending} aria-label="Send message"
                className="h-10 w-10 rounded-full bg-green-500 hover:bg-green-600 text-white flex items-center justify-center shrink-0 disabled:opacity-40 disabled:hover:bg-green-500 transition-colors">
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
            <p className="hidden md:block text-[11px] text-muted-foreground mt-1.5 pl-1">Enter to send · Shift + Enter for a new line · paste or drop files to attach</p>
          </>
        )}
      </div>

      {lightbox && (
        <div className="fixed inset-0 z-[90] bg-black/85 flex items-center justify-center p-4" onClick={() => setLightbox(null)}
          role="dialog" aria-label="Photo" onKeyDown={(e) => e.key === "Escape" && setLightbox(null)} tabIndex={-1} ref={(el) => el?.focus()}>
          <button className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white" aria-label="Close"><X className="w-5 h-5" /></button>
          <a href={lightbox} download className="absolute top-4 right-16 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white" aria-label="Download" onClick={(e) => e.stopPropagation()}>
            <Download className="w-5 h-5" />
          </a>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="" className="max-w-full max-h-full object-contain rounded" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
    {aside?.(conv, load)}
    </div>
  );
}

function MediaView({ msg, onOpenImage, onLoad }: { msg: InboxMessage; onOpenImage: (url: string) => void; onLoad: () => void }) {
  const [retrying, setRetrying] = useState(false);
  const url = `/api/whatsapp/media/${msg.id}`;
  const mime = (msg.mediaMime ?? "").toLowerCase();
  if (msg.mediaState === "pending") {
    return <div className="flex items-center gap-2 text-xs text-muted-foreground py-6 px-8"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>;
  }
  if (msg.mediaState === "failed") {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
        <AlertCircle className="w-4 h-4" /> This file couldn&apos;t be loaded
        {msg.direction === "inbound" && (
          <button type="button" disabled={retrying} className="underline underline-offset-2 hover:text-foreground disabled:opacity-60"
            onClick={async () => {
              setRetrying(true);
              try { await fetch(`/api/whatsapp/media/${msg.id}?retry=1`); } catch { /* the poll shows the result */ }
              setRetrying(false); onLoad();
            }}>{retrying ? "Retrying…" : "Retry"}</button>
        )}
      </div>
    );
  }
  if (msg.type === "image" || msg.type === "sticker") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt={msg.type === "sticker" ? "Sticker" : "Photo"} onLoad={onLoad} onClick={() => onOpenImage(url)}
        className={`rounded-md cursor-zoom-in object-cover ${msg.type === "sticker" ? "w-32 h-32 object-contain" : "max-h-72 max-w-full min-w-40"}`} />
    );
  }
  if (msg.type === "video") {
    return <video src={url} controls preload="metadata" onLoadedMetadata={onLoad} className="rounded-md max-h-72 max-w-full bg-black" />;
  }
  if (msg.type === "audio") {
    return <audio src={url} controls preload="metadata" className="w-64 max-w-full" />;
  }
  const name = msg.mediaName ?? (mime.includes("pdf") ? "Document.pdf" : "Document");
  return (
    <a href={url} target="_blank" rel="noreferrer" download={mime.includes("pdf") ? undefined : name}
      className="flex items-center gap-3 rounded-md bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 px-3 py-2.5 min-w-56 max-w-full">
      <div className="w-9 h-9 rounded-md bg-white/70 dark:bg-white/10 flex items-center justify-center shrink-0"><FileText className="w-5 h-5 text-red-500" /></div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">{name}</p>
        <p className="text-[11px] text-muted-foreground">{[mime.split("/")[1]?.toUpperCase(), formatSize(msg.mediaSize)].filter(Boolean).join(" · ")}</p>
      </div>
      <Download className="w-4 h-4 text-muted-foreground shrink-0" />
    </a>
  );
}

function Bubble({ msg, first, onOpenImage, onMediaLoad, quoted, who, onReply, onDelete }: {
  msg: InboxMessage; first: boolean; onOpenImage: (url: string) => void; onMediaLoad: () => void;
  /** the message this one replies to: undefined = not a reply, null = not in the loaded history */
  quoted?: InboxMessage | null; who: string; onReply: () => void; onDelete: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const out = msg.direction === "outbound";
  const hasMedia = !!msg.mediaState;
  const caption = hasMedia ? msg.body : messageText(msg);
  const canReply = !!msg.waMessageId && msg.status !== "failed";

  // Open the options upward when there isn't room below (e.g. the last message above the composer)
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    if (!menu || !bubbleRef.current) return;
    let sc: HTMLElement | null = bubbleRef.current.parentElement;
    while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
    const r = bubbleRef.current.getBoundingClientRect();
    const box = sc ? sc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const below = box.bottom - r.top - 28, above = r.top - box.top;
    setUp(below < 190 && above > below);
  }, [menu]);

  // Touch gestures: swipe right = reply, press and hold = options
  const [dx, setDx] = useState(0);
  const g = useRef({ x: 0, y: 0, mode: "" as "" | "h" | "v", timer: 0 as unknown as ReturnType<typeof setTimeout>, held: false, moved: false });
  const clearTimer = () => clearTimeout(g.current.timer);
  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    const s = g.current;
    s.x = e.clientX; s.y = e.clientY; s.mode = ""; s.held = false; s.moved = false;
    clearTimer();
    s.timer = setTimeout(() => {
      s.held = true;
      try { navigator.vibrate?.(15); } catch { /* not supported */ }
      setMenu(true); setConfirm(false); setDx(0);
    }, 450);
  };
  const onMove = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    const s = g.current;
    const mx = e.clientX - s.x, my = e.clientY - s.y;
    if (!s.mode && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
      s.mode = Math.abs(mx) > Math.abs(my) * 1.4 ? "h" : "v";
      clearTimer();
    }
    if (s.mode === "h" && canReply && !s.held) {
      s.moved = true;
      setDx(Math.max(0, Math.min(mx, 90)));
    }
  };
  const onUp = () => {
    clearTimer();
    const s = g.current;
    if (s.mode === "h" && canReply && dx >= 56) { try { navigator.vibrate?.(10); } catch { /* not supported */ } onReply(); }
    setDx(0);
  };
  return (
    <div
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { clearTimer(); setDx(0); }}
      onContextMenu={(e) => { e.preventDefault(); setMenu(true); setConfirm(false); }}
      onClickCapture={(e) => { if (g.current.held || g.current.moved) { e.stopPropagation(); e.preventDefault(); g.current.held = false; g.current.moved = false; } }}
      style={{ touchAction: "pan-y" }}
      className={`msg-bubble group relative flex ${out ? "justify-end" : "justify-start"} ${first ? "mt-2" : "mt-0.5"} ${Date.now() - new Date(msg.createdAt).getTime() < 8000 ? "bubble-in" : ""}`}>
      {dx > 0 && (
        <span aria-hidden className="absolute left-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-black/10 dark:bg-white/15 flex items-center justify-center text-neutral-600 dark:text-neutral-200"
          style={{ opacity: Math.min(1, dx / 56), transform: `translateY(-50%) scale(${dx >= 56 ? 1.1 : 0.8})` }}>
          <Reply className="w-4 h-4" />
        </span>
      )}
      <div
        ref={bubbleRef}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? "none" : "transform 180ms ease-out" }}
        className={`relative max-w-[85%] md:max-w-[70%] ${hasMedia ? "p-1" : "px-3 pt-1.5 pb-1"} text-sm shadow-sm rounded-lg ${
          out
            ? `bg-[#d9fdd3] dark:bg-[#005c4b] text-neutral-900 dark:text-neutral-50 ${first ? "rounded-tr-none" : ""}`
            : `bg-white dark:bg-[#202c33] text-neutral-900 dark:text-neutral-50 ${first ? "rounded-tl-none" : ""}`
        }`}
      >
        {first && (
          <span aria-hidden className={`absolute top-0 w-2 h-2.5 ${out ? "-right-2 text-[#d9fdd3] dark:text-[#005c4b]" : "-left-2 text-white dark:text-[#202c33]"}`}>
            <svg viewBox="0 0 8 10" className="w-full h-full fill-current">{out ? <path d="M0 0h8L0 10z" /> : <path d="M8 0H0l8 10z" />}</svg>
          </span>
        )}
        <button onClick={() => { setMenu((o) => !o); setConfirm(false); }} aria-label="Message options" aria-expanded={menu}
          className={`absolute top-0.5 right-0.5 z-10 h-6 w-6 rounded-full flex items-center justify-center bg-inherit text-muted-foreground hover:text-foreground transition-opacity ${menu ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}>
          <ChevronDown className="w-4 h-4" />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
            <div role="menu" className={`absolute ${up ? "bottom-full mb-1" : "top-7"} z-30 w-48 rounded-lg border bg-popover text-popover-foreground shadow-lg p-1 text-sm ${out ? "right-0" : "left-0"}`}>
              {confirm ? (
                <div className="p-2 space-y-2">
                  <p className="text-xs">Delete from the CRM? It stays on the customer&apos;s phone.</p>
                  <div className="flex gap-2">
                    <button onClick={() => { setMenu(false); onDelete(); }} className="flex-1 h-7 rounded-md bg-red-600 text-white text-xs font-medium hover:bg-red-700">Delete</button>
                    <button onClick={() => setConfirm(false)} className="flex-1 h-7 rounded-md border text-xs hover:bg-muted">Cancel</button>
                  </div>
                </div>
              ) : (
                <>
                  {canReply && (
                    <button role="menuitem" onClick={() => { setMenu(false); onReply(); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-md hover:bg-accent"><Reply className="w-4 h-4" /> Reply</button>
                  )}
                  {caption && (
                    <button role="menuitem" onClick={() => { navigator.clipboard?.writeText(caption).then(() => { setCopied(true); setTimeout(() => { setCopied(false); setMenu(false); }, 700); }).catch(() => setMenu(false)); }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-md hover:bg-accent"><Copy className="w-4 h-4" /> {copied ? "Copied" : "Copy text"}</button>
                  )}
                  <button role="menuitem" onClick={() => setConfirm(true)} className="w-full flex items-center gap-2 px-3 py-2 rounded-md hover:bg-accent text-red-600 dark:text-red-400"><Trash2 className="w-4 h-4" /> Delete</button>
                </>
              )}
            </div>
          </>
        )}
        {quoted !== undefined && (
          <div className="mb-1 rounded-md border-l-4 border-green-500 bg-black/5 dark:bg-white/10 px-2.5 py-1.5 text-xs">
            <p className="font-medium text-green-700 dark:text-green-400">{quoted ? (quoted.direction === "outbound" ? "You" : who) : "Earlier message"}</p>
            <p className="line-clamp-2 text-neutral-600 dark:text-neutral-300">{quoted ? messageText(quoted) : "Not in the loaded history"}</p>
          </div>
        )}
        {hasMedia && <MediaView msg={msg} onOpenImage={onOpenImage} onLoad={onMediaLoad} />}
        {caption && <p className={`whitespace-pre-wrap break-words ${hasMedia ? "px-2 pt-1.5" : ""}`}>{linkify(caption)}</p>}
        <div className={`flex items-center justify-end gap-1 float-right ml-3 ${hasMedia && !caption ? "mr-1.5 mb-0.5 mt-0.5" : "-mt-0.5 translate-y-0.5"} ${hasMedia ? "pr-1.5" : ""}`}>
          <span className="text-[10px] text-neutral-500 dark:text-neutral-300/70">{clockTime(msg.createdAt)}</span>
          {out && <Ticks status={msg.status} />}
        </div>
        <div className="clear-both" />
        {out && msg.status === "failed" && <p className="text-[11px] text-red-600 dark:text-red-400 pb-0.5 px-1">Not delivered</p>}
      </div>
    </div>
  );
}

/** Makes links in message text clickable. */
function linkify(text: string): React.ReactNode[] {
  return text.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
    /^https?:\/\//.test(part)
      ? <a key={i} href={part} target="_blank" rel="noreferrer" className="text-sky-600 dark:text-sky-400 underline break-all">{part}</a>
      : part
  );
}
