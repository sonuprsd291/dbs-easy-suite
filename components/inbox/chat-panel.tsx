"use client";

import { VoiceText } from "./voice-text";
import { AiReplies } from "@/components/inbox/ai-replies";
import { ChatSkeleton } from "@/components/ui/skeletons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { TemplatePicker, fillTemplate, loadTemplates, type Template } from "@/components/leads/template-picker";
import { useTeam } from "@/components/auth/use-team";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { webmToOgg } from "@/lib/ogg-opus";
import { WaTemplateFields, tplReady, type WaTpl } from "@/components/leads/wa-template-fields";
import {
  AlertCircle, Check, CheckCheck, ChevronDown, Clock, Contact, Copy, Download, FileText, Loader2, Lock, Mic, LocateFixed, MapPin, Paperclip, Reply, Search, Send, Square, StickyNote, Trash2, X, Zap,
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
  status?: "open" | "closed";
  optedOut?: number;
  /** whatsapp | instagram | messenger */
  channel?: string;
  handle?: string | null;
}

const REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "🎉"];

const MAX_MB = 100;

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
  // Attachments waiting to go (WhatsApp sends one file per message, so several go one after another)
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0] ?? null;
  const setFile = useCallback((f: File | null) => setFiles(f ? [f] : []), []);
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
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const team = useTeam();
  const { user: me } = useCurrentUser();
  const nameOf = useCallback((id?: string | null) => (id === "auto" ? "Auto-reply" : id === "broadcast" ? "Broadcast" : id === "sequence" ? "Automated message" : id ? team.find((t) => t.id === id)?.name ?? null : null), [team]);

  // Quick replies: type "/" to pick a saved message
  const [saved, setSaved] = useState<Template[]>([]);
  const [qrIndex, setQrIndex] = useState(0);
  useEffect(() => { loadTemplates().then((t) => setSaved(t.filter((x) => x.channel !== "email"))); }, []);
  const qrQuery = mode === "reply" && /^\/\S*$/.test(text) ? text.slice(1).toLowerCase() : null;
  const qrItems = useMemo(() => qrQuery === null ? [] : saved.filter((t) => !qrQuery || t.name.toLowerCase().includes(qrQuery) || t.body.toLowerCase().includes(qrQuery)).slice(0, 8), [qrQuery, saved]);
  useEffect(() => setQrIndex(0), [qrQuery]);
  function applyQuickReply(t: Template) {
    const filled = fillTemplate(t.body, { name: conv?.lead?.name ?? conv?.name ?? "", company: conv?.lead?.company, phone: conv?.phone }, me?.name ?? "");
    setText(filled);
    requestAnimationFrame(() => { const el = taRef.current; if (el) { el.focus(); el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 144)}px`; } });
  }

  // Voice notes
  const [rec, setRec] = useState<{ started: number } | null>(null);
  const recRef = useRef<{ mr: MediaRecorder; chunks: Blob[]; stream: MediaStream; cancel: boolean } | null>(null);
  async function startRecording() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported?.(t));
      const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const r = { mr, chunks: [] as Blob[], stream, cancel: false };
      recRef.current = r;
      mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        if (r.cancel || !r.chunks.length) return;
        const blob = new Blob(r.chunks, { type: mr.mimeType || type || "audio/webm" });
        try {
          let f: File;
          if (/webm/.test(blob.type)) f = new File([webmToOgg(new Uint8Array(await blob.arrayBuffer())) as BlobPart], "voice-note.ogg", { type: "audio/ogg" });
          else if (/mp4|aac/.test(blob.type)) f = new File([blob], "voice-note.m4a", { type: "audio/mp4" });
          else f = new File([blob], "voice-note.ogg", { type: "audio/ogg" });
          setFile(f);
        } catch { setError("Couldn't prepare the voice note. Try again, or attach an audio file."); }
      };
      mr.start(250);
      setRec({ started: Date.now() });
    } catch (e) {
      const n = e instanceof Error ? e.name : "";
      setError(n === "NotAllowedError" || n === "SecurityError" ? "Allow microphone access for this site in your browser to record a voice note."
        : n === "NotFoundError" ? "No microphone found on this device." : "Couldn't start recording on this browser. Attach an audio file instead.");
    }
  }
  function stopRecording(cancel = false) {
    const r = recRef.current;
    if (!r) return;
    r.cancel = cancel;
    if (r.mr.state !== "inactive") r.mr.stop();
  }
  useEffect(() => () => { const r = recRef.current; if (r) { r.cancel = true; if (r.mr.state !== "inactive") r.mr.stop(); } }, []);
  useEffect(() => { if (!rec) return; const t = setInterval(() => setTick((n) => n + 1), 500); return () => clearInterval(t); }, [rec]);

  // Contact cards and the attach menu
  const [attachMenu, setAttachMenu] = useState(false);
  const [cardPicker, setCardPicker] = useState(false);
  const [locPicker, setLocPicker] = useState(false);
  async function sendCard(leadId: string) {
    if (!conv) return;
    setCardPicker(false); setSending(true); setError(""); stickRef.current = true;
    const res = await fetch("/api/whatsapp/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: conv.id, contactLeadId: leadId }) }).catch(() => null);
    if (!res?.ok) setError((await res?.json().catch(() => ({})))?.error || "Contact card not delivered");
    await load(); onActivity?.(); setSending(false);
  }

  async function addNote() {
    if (!conv || sending || !text.trim()) return;
    const body = text.trim();
    setSending(true); setError(""); setText(""); stickRef.current = true;
    if (taRef.current) taRef.current.style.height = "auto";
    const res = await fetch(`/api/whatsapp/conversations/${conv.id}/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: body }) }).catch(() => null);
    if (!res?.ok) { setError((await res?.json().catch(() => ({})))?.error || "Could not save the note"); setText(body); }
    await load(); setSending(false);
  }

  async function react(m: InboxMessage, emoji: string) {
    const next = m.reaction === emoji ? "" : emoji;
    setConv((c) => c && { ...c, messages: c.messages.map((x) => x.id === m.id ? { ...x, reaction: next || null } : x) });
    const r = await fetch(`/api/whatsapp/messages/${m.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reaction: next }) }).catch(() => null);
    if (!r?.ok) { setError((await r?.json().catch(() => ({})))?.error || "Reaction not sent"); await load(); }
  }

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
      const same = a.length === b.length && a.every((m, i) => m.id === b[i].id && m.status === b[i].status && m.mediaState === b[i].mediaState && m.reaction === b[i].reaction && m.theirReaction === b[i].theirReaction);
      return same && prev.lead?.id === data.lead?.id && prev.lead?.assignedTo === data.lead?.assignedTo && prev.status === data.status && prev.optedOut === data.optedOut ? prev : data;
    });
  }, []);

  useEffect(() => {
    activeId.current = conversationId;
    stickRef.current = true;
    limitRef.current = 60; setLimit(60);
    setConv(null); setText(""); setFile(null); setError(""); setReplyTo(null); setMode("reply"); setCardPicker(false); setAttachMenu(false);
    load();
    // refresh quickly while the tab is visible; stay quiet in the background
    const t = setInterval(() => { if (!document.hidden) load(true); }, 4000);
    const onVisible = () => { if (!document.hidden) load(true); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { activeId.current = ""; clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [conversationId, load]);

  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 60000); return () => clearInterval(t); }, []);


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

  function pickFiles(list: FileList | File[] | null | undefined) {
    if (conv && conv.channel && conv.channel !== "whatsapp") { setError("Only text replies can be sent on Instagram and Messenger from here."); return; }
    const arr = Array.from(list ?? []);
    if (!arr.length) return;
    const big = arr.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) { setError(`${big.name} is larger than ${MAX_MB} MB, the most WhatsApp allows`); return; }
    setError(""); setFiles((cur) => [...cur, ...arr].slice(0, 10));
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
        body: JSON.stringify({ conversationId: conv.id, template: { ...tpl, params: tpl.params.map((p) => fillTemplate(p, who, me?.name ?? "")) } }),
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error || "Template not delivered");
      else { setTplOpen(false); setTpl({ name: "", language: "en", params: [] }); }
      await load();
      onActivity?.();
    } catch { setError("Could not reach the server"); }
    finally { setSending(false); }
  }

  async function send() {
    if (!conv || sending || (!text.trim() && !files.length)) return;
    const body = text.trim();
    const queue = files;
    const reply = replyTo;
    setSending(true); setError(""); setText(""); setFiles([]); setReplyTo(null);
    if (taRef.current) taRef.current.style.height = "auto";
    stickRef.current = true;
    const failed: File[] = [];
    let err = "";
    try {
      if (queue.length) {
        // One message per file; the caption and the reply go with the first
        for (let i = 0; i < queue.length; i++) {
          const fd = new FormData();
          fd.append("conversationId", conv.id);
          fd.append("file", queue[i]);
          if (i === 0 && body) fd.append("caption", body);
          if (i === 0 && reply?.waMessageId) fd.append("replyToWaId", reply.waMessageId);
          const res = await fetch("/api/whatsapp/send", { method: "POST", body: fd }).catch(() => null);
          if (!res?.ok) { failed.push(queue[i]); err = (await res?.json().catch(() => ({})))?.error || (res ? "Not delivered" : "Could not reach the server"); }
          if (queue.length > 1) await load();
        }
      } else {
        const res = await fetch("/api/whatsapp/send", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId: conv.id, text: body, replyToWaId: reply?.waMessageId ?? undefined }),
        }).catch(() => null);
        if (!res?.ok) err = (await res?.json().catch(() => ({})))?.error || (res ? "Message not delivered" : "Could not reach the server");
      }
      if (err) {
        // keep what didn't go so nothing is lost
        setError(queue.length > 1 ? `${failed.length} of ${queue.length} files didn't go: ${err}` : err);
        if (!queue.length || failed.length === queue.length) { setText(body); setReplyTo(reply); }
        setFiles(failed);
      }
      await load();
      onActivity?.();
    } finally { setSending(false); }
  }

  async function sendLocation(loc: { latitude: number; longitude: number; name: string; address: string }) {
    if (!conv) return;
    setLocPicker(false); setSending(true); setError(""); stickRef.current = true;
    const res = await fetch("/api/whatsapp/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: conv.id, location: loc }) }).catch(() => null);
    if (!res?.ok) setError((await res?.json().catch(() => ({})))?.error || "Location not delivered");
    await load(); onActivity?.(); setSending(false);
  }

  const thread = useMemo(() => {
    if (!conv) return [];
    const out: ({ kind: "day"; key: string; label: string } | { kind: "msg"; msg: InboxMessage; first: boolean })[] = [];
    let lastDay = "", lastDir = "";
    for (const m of conv.messages) {
      const k = dayKey(m.createdAt);
      if (k !== lastDay) { out.push({ kind: "day", key: k, label: dayLabel(m.createdAt) }); lastDay = k; lastDir = ""; }
      const dir = m.direction === "outbound" ? `out:${m.sentBy ?? ""}` : m.direction;
      out.push({ kind: "msg", msg: m, first: dir !== lastDir });
      lastDir = dir;
    }
    return out;
  }, [conv]);

  const win = conv ? replyWindow(conv.messages, conv.lastInboundAt) : null;
  const social = !!conv?.channel && conv.channel !== "whatsapp";

  if (!conv) {
    return <div className="flex-1 flex flex-col min-h-0 bg-[#efeae2] dark:bg-[#0b141a]"><ChatSkeleton /></div>;
  }

  return (
    <div className="flex flex-1 min-h-0 min-w-0">
    <div
      className="flex-1 flex flex-col min-h-0 min-w-0 relative"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); pickFiles(e.dataTransfer.files); }}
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
              item.msg.direction === "note" ? (
                <NoteCard key={item.msg.id} msg={item.msg} author={nameOf(item.msg.sentBy) ?? "Teammate"} />
              ) : (
              <Bubble key={item.msg.id} msg={item.msg} first={item.first} onOpenImage={setLightbox} onMediaLoad={onMediaLoad}
                sender={item.msg.direction === "outbound" && item.first ? nameOf(item.msg.sentBy) : null}
                onReact={(e) => react(item.msg, e)}
                quoted={item.msg.replyToWaId ? conv.messages.find((m) => m.waMessageId === item.msg.replyToWaId) ?? null : undefined}
                who={conv.lead?.name ?? conv.name ?? "Customer"}
                onReply={() => { setReplyTo(item.msg); taRef.current?.focus(); }}
                onDelete={async () => {
                  const r = await fetch(`/api/whatsapp/messages/${item.msg.id}`, { method: "DELETE" }).catch(() => null);
                  if (r?.ok) { if (replyTo?.id === item.msg.id) setReplyTo(null); await load(); onActivity?.(); } else setError("Could not delete the message");
                }} />
              )
            )
          )}
        </div>
      </div>

      {dragging && (
        <div className="absolute inset-0 z-20 bg-indigo-500/10 border-2 border-dashed border-indigo-500 flex items-center justify-center pointer-events-none">
          <span className="px-4 py-2 rounded-lg bg-card shadow text-sm font-medium">Drop to attach</span>
        </div>
      )}

      <div className={`border-t px-3 md:px-4 py-3 shrink-0 ${mode === "note" ? "bg-amber-50 dark:bg-amber-950/30" : "bg-card"}`}>
        <div className="flex items-center gap-1 mb-2" role="tablist" aria-label="Message or note">
          {([["reply", "Reply", Send], ["note", "Private note", StickyNote]] as const).map(([k, label, Icon]) => (
            <button key={k} role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setTimeout(() => taRef.current?.focus(), 0); }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${mode === k
                ? k === "note" ? "bg-amber-200/80 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100" : "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"
                : "text-muted-foreground hover:bg-muted"}`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
          {conv.optedOut ? <span className="ml-auto text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground" title="They replied STOP, so broadcasts skip them">Opted out of broadcasts</span> : null}
        </div>
        {error && (
          <div role="alert" className="flex items-start gap-2 mb-2 text-xs rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> <span className="min-w-0 break-words">{error}</span>
          </div>
        )}
        {tplOpen && mode === "reply" && (
          <div className="mb-2 rounded-xl border bg-card p-3 space-y-2">
            <p className="text-xs font-medium">Send an approved template <span className="text-muted-foreground font-normal">· works even after the 24-hour window</span></p>
            <WaTemplateFields field="w-full rounded-md border bg-background px-2 py-1.5 text-sm" value={tpl} onChange={setTpl} quick="lead" />
            <div className="flex gap-2">
              <button onClick={sendTemplate} disabled={!tplReady(tpl) || sending} className="rounded-lg bg-green-600 text-white px-3 py-1.5 text-sm font-medium disabled:opacity-50">{sending ? "Sending…" : "Send template"}</button>
              <button onClick={() => setTplOpen(false)} className="rounded-lg border px-3 py-1.5 text-sm hover:bg-muted">Cancel</button>
            </div>
          </div>
        )}
        {mode === "reply" && win && !win.open && social ? (
          <div className="flex flex-wrap items-center gap-2.5 text-sm rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-4 py-3">
            <Clock className="w-4 h-4 shrink-0" />
            <p className="flex-1 min-w-48"><span className="font-medium">The 24-hour reply window is closed.</span> Meta only allows replies within 24 hours of their last message. You can reply when they write again, or leave your team a note.</p>
          </div>
        ) : mode === "reply" && win && !win.open ? (
          !tplOpen && (
            <div className="flex flex-wrap items-center gap-2.5 text-sm rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-4 py-3">
              <Clock className="w-4 h-4 shrink-0" />
              <p className="flex-1 min-w-48"><span className="font-medium">The 24-hour reply window is closed.</span> Send an approved template to start talking again, or leave your team a note.</p>
              <button onClick={() => setTplOpen(true)} className="rounded-lg bg-green-600 text-white px-3 py-1.5 text-xs font-medium hover:bg-green-700">Send template</button>
            </div>
          )
        ) : (
          <>
            {mode === "reply" && files.length > 0 && (
              <ul className="mb-2 space-y-1.5" aria-label="Attachments">
                {files.map((f, i) => <AttachmentChip key={`${f.name}-${f.size}-${i}`} file={f} onRemove={() => setFiles((cur) => cur.filter((_, j) => j !== i))} />)}
                {files.length > 1 && <li className="text-[11px] text-muted-foreground pl-1">{files.length} files go as {files.length} messages{text.trim() ? "; the caption goes with the first" : ""}.</li>}
              </ul>
            )}
            {mode === "reply" && (
              <div className="mb-1.5 pl-1 flex items-center gap-2 flex-wrap">
                {!social && <button type="button" onClick={() => setTplOpen((o) => !o)} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted">
                  <FileText className="w-3.5 h-3.5" /> Send template
                </button>}
                <TemplatePicker channel="whatsapp" lead={{ name: conv?.lead?.name ?? conv?.name ?? "", company: conv?.lead?.company, phone: conv?.phone }}
                  onPick={(t) => { setText(t.body); setTimeout(() => taRef.current?.focus(), 0); }} />
                <AiReplies conversationId={conv.id} onPick={(t) => { setText(t); setTimeout(() => taRef.current?.focus(), 0); }} />
              </div>
            )}
            {mode === "reply" && replyTo && (
              <div className="flex items-start gap-2 mb-2 rounded-lg border-l-4 border-green-500 bg-muted/60 pl-3 pr-1.5 py-1.5 text-xs">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-green-700 dark:text-green-400">{replyTo.direction === "outbound" ? "You" : conv.lead?.name ?? conv.name ?? "Customer"}</p>
                  <p className="truncate text-muted-foreground">{messageText(replyTo)}</p>
                </div>
                <button onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="p-1 rounded hover:bg-muted"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}
            <div className="relative flex items-end gap-2">
              {qrQuery !== null && (
                <div role="listbox" aria-label="Quick replies" className="absolute bottom-full left-0 right-0 mb-2 z-30 rounded-xl border bg-popover text-popover-foreground shadow-lg overflow-hidden">
                  <p className="px-3 pt-2 pb-1 text-[11px] font-medium text-muted-foreground flex items-center gap-1"><Zap className="w-3 h-3" /> Quick replies</p>
                  {qrItems.length === 0 ? (
                    <p className="px-3 pb-3 text-xs text-muted-foreground">{saved.length ? "No saved reply matches." : "No saved replies yet."} Admins add them in Settings → Data &amp; logs → Message templates.</p>
                  ) : (
                    <ul className="max-h-64 overflow-y-auto pb-1">
                      {qrItems.map((t, i) => (
                        <li key={t.id} role="option" aria-selected={i === qrIndex}>
                          <button onMouseDown={(e) => { e.preventDefault(); applyQuickReply(t); }} onMouseEnter={() => setQrIndex(i)}
                            className={`w-full text-left px-3 py-2 ${i === qrIndex ? "bg-accent" : ""}`}>
                            <span className="text-sm font-medium">/{t.name}</span>
                            <span className="block text-xs text-muted-foreground truncate">{t.body}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {mode === "reply" && !social && (
                <div className="relative shrink-0">
                  <input ref={fileRef} type="file" multiple hidden onChange={(e) => { pickFiles(e.target.files); e.target.value = ""; }} />
                  <button onClick={() => setAttachMenu((o) => !o)} aria-label="Attach" aria-expanded={attachMenu} title="Attach a file or a contact card"
                    className="h-10 w-10 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground">
                    <Paperclip className="w-5 h-5" />
                  </button>
                  {attachMenu && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => setAttachMenu(false)} />
                      <div role="menu" className="absolute bottom-full mb-2 left-0 z-30 w-56 rounded-xl border bg-popover text-popover-foreground shadow-lg p-1 text-sm">
                        <button role="menuitem" onClick={() => { setAttachMenu(false); fileRef.current?.click(); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-accent"><FileText className="w-4 h-4 text-indigo-500" /> Photos, videos or files</button>
                        <button role="menuitem" onClick={() => { setAttachMenu(false); setCardPicker(true); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-accent"><Contact className="w-4 h-4 text-sky-500" /> Contact card</button>
                        <button role="menuitem" onClick={() => { setAttachMenu(false); setLocPicker(true); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-accent"><MapPin className="w-4 h-4 text-red-500" /> Location</button>
                      </div>
                    </>
                  )}
                </div>
              )}
              {rec ? (
                <div className="flex-1 h-10 flex items-center gap-3 rounded-2xl border bg-background px-4 text-sm" role="status">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                  <span className="tabular-nums">{fmtSecs((Date.now() - rec.started) / 1000)}</span>
                  <span className="text-muted-foreground text-xs">Recording…</span>
                  <button onClick={() => stopRecording(true)} className="ml-auto text-xs text-muted-foreground hover:text-foreground underline underline-offset-2">Cancel</button>
                </div>
              ) : (
              <textarea
                ref={taRef}
                className={`flex-1 resize-none rounded-2xl border px-4 py-2.5 text-sm max-h-36 focus:outline-none focus:ring-2 ${mode === "note" ? "bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 focus:ring-amber-500" : "bg-background focus:ring-green-500"}`}
                placeholder={mode === "note" ? "Note for your team. @name to notify someone" : file ? "Add a caption" : "Message · / for quick replies"}
                aria-label={mode === "note" ? "Private note" : "Message"}
                value={text}
                rows={1}
                onChange={(e) => {
                  setText(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 144)}px`;
                }}
                onPaste={(e) => {
                  if (mode === "note") return;
                  const pasted = Array.from(e.clipboardData.files);
                  if (pasted.length) { e.preventDefault(); pickFiles(pasted); }
                }}
                onKeyDown={(e) => {
                  if (qrQuery !== null && qrItems.length) {
                    if (e.key === "ArrowDown") { e.preventDefault(); setQrIndex((i) => (i + 1) % qrItems.length); return; }
                    if (e.key === "ArrowUp") { e.preventDefault(); setQrIndex((i) => (i - 1 + qrItems.length) % qrItems.length); return; }
                    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); applyQuickReply(qrItems[qrIndex] ?? qrItems[0]); return; }
                  }
                  if (qrQuery !== null && e.key === "Escape") { e.preventDefault(); setText(""); return; }
                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (mode === "note") addNote(); else send(); }
                }}
              />
              )}
              {mode === "reply" && !social && !text.trim() && !file ? (
                rec ? (
                  <button onClick={() => stopRecording(false)} aria-label="Stop recording"
                    className="h-10 w-10 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center shrink-0"><Square className="w-4 h-4 fill-current" /></button>
                ) : (
                  <button onClick={startRecording} disabled={sending} aria-label="Record a voice note" title="Record a voice note"
                    className="h-10 w-10 rounded-full bg-green-500 hover:bg-green-600 text-white flex items-center justify-center shrink-0 disabled:opacity-40"><Mic className="w-5 h-5" /></button>
                )
              ) : (
                <button onClick={mode === "note" ? addNote : send} disabled={(!text.trim() && !file) || sending} aria-label={mode === "note" ? "Save note" : "Send message"}
                  className={`h-10 w-10 rounded-full text-white flex items-center justify-center shrink-0 disabled:opacity-40 transition-colors ${mode === "note" ? "bg-amber-500 hover:bg-amber-600" : "bg-green-500 hover:bg-green-600 disabled:hover:bg-green-500"}`}>
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === "note" ? <Lock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                </button>
              )}
            </div>
            <p className="hidden md:block text-[11px] text-muted-foreground mt-1.5 pl-1">
              {mode === "note" ? "Enter to save · only your team sees notes" : social ? "Enter to send · / for quick replies · text only on Instagram and Messenger" : "Enter to send · / for quick replies · paste or drop files to attach · mic for a voice note"}
            </p>
          </>
        )}
      </div>

      {cardPicker && <ContactCardPicker onPick={sendCard} onClose={() => setCardPicker(false)} />}
      {locPicker && <LocationPicker onSend={sendLocation} onClose={() => setLocPicker(false)} />}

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
  // A format the browser can't play (e.g. 3GP video, animated sticker) falls back to a download card
  const [broken, setBroken] = useState(false);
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
  if (!broken && (msg.type === "image" || msg.type === "sticker")) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt={msg.type === "sticker" ? "Sticker" : "Photo"} onLoad={onLoad} onError={() => setBroken(true)} onClick={() => msg.type !== "sticker" && onOpenImage(url)}
        className={`rounded-md cursor-zoom-in object-cover ${msg.type === "sticker" ? "w-32 h-32 object-contain" : "max-h-72 max-w-full min-w-40"}`} />
    );
  }
  if (!broken && msg.type === "video") {
    return <video src={url} controls playsInline preload="metadata" onLoadedMetadata={onLoad} onError={() => setBroken(true)} className="rounded-md max-h-80 max-w-full bg-black" />;
  }
  if (!broken && msg.type === "audio") return <VoicePlayer src={url} out={msg.direction === "outbound"} onError={() => setBroken(true)} />;
  const name = msg.mediaName ?? ({ video: "Video", audio: "Audio", image: "Photo", sticker: "Sticker" } as Record<string, string>)[msg.type] ?? (mime.includes("pdf") ? "Document.pdf" : "Document");
  return (
    <a href={url} target="_blank" rel="noreferrer" download={mime.includes("pdf") ? undefined : name}
      className="flex items-center gap-3 rounded-md bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 px-3 py-2.5 w-64 max-w-full">
      <div className="w-9 h-9 rounded-md bg-white/70 dark:bg-white/10 flex items-center justify-center shrink-0"><FileText className="w-5 h-5 text-red-500" /></div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">{name}</p>
        <p className="text-[11px] text-muted-foreground">{[mime.split("/")[1]?.toUpperCase(), formatSize(msg.mediaSize)].filter(Boolean).join(" · ")}</p>
      </div>
      <Download className="w-4 h-4 text-muted-foreground shrink-0" />
    </a>
  );
}

function Bubble({ msg, first, onOpenImage, onMediaLoad, quoted, who, onReply, onDelete, sender, onReact }: {
  msg: InboxMessage; first: boolean; onOpenImage: (url: string) => void; onMediaLoad: () => void;
  /** who sent an outbound message (teammate, Auto-reply, Broadcast), shown on the first of a run */
  sender?: string | null; onReact: (emoji: string) => void;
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
      className={`msg-bubble group relative flex ${out ? "justify-end" : "justify-start"} ${first ? "mt-2" : "mt-0.5"} ${msg.reaction || msg.theirReaction ? "mb-3.5" : ""} ${Date.now() - new Date(msg.createdAt).getTime() < 8000 ? "bubble-in" : ""}`}>
      {dx > 0 && (
        <span aria-hidden className="absolute left-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-black/10 dark:bg-white/15 flex items-center justify-center text-neutral-600 dark:text-neutral-200"
          style={{ opacity: Math.min(1, dx / 56), transform: `translateY(-50%) scale(${dx >= 56 ? 1.1 : 0.8})` }}>
          <Reply className="w-4 h-4" />
        </span>
      )}
      <div
        ref={bubbleRef}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? "none" : "transform 180ms ease-out" }}
        className={`relative max-w-[85%] md:max-w-[70%] ${hasMedia ? "p-1" : "px-3 pt-1.5 pb-1"} text-sm rounded-lg ${msg.type === "sticker" && !msg.body ? "!bg-transparent shadow-none" : "shadow-sm"} ${
          out
            ? `bg-[#d9fdd3] dark:bg-[#005c4b] text-neutral-900 dark:text-neutral-50 ${first ? "rounded-tr-none" : ""}`
            : `bg-white dark:bg-[#202c33] text-neutral-900 dark:text-neutral-50 ${first ? "rounded-tl-none" : ""}`
        }`}
      >
        {first && !(msg.type === "sticker" && !msg.body) && (
          <span aria-hidden className={`absolute top-0 w-2 h-2.5 ${out ? "-right-2 text-[#d9fdd3] dark:text-[#005c4b]" : "-left-2 text-white dark:text-[#202c33]"}`}>
            <svg viewBox="0 0 8 10" className="w-full h-full fill-current">{out ? <path d="M0 0h8L0 10z" /> : <path d="M8 0H0l8 10z" />}</svg>
          </span>
        )}
        <button onClick={() => { setMenu((o) => !o); setConfirm(false); }} aria-label="Message options" aria-expanded={menu}
          className={`absolute top-0.5 right-0.5 z-10 h-6 w-8 rounded-tr-lg flex items-center justify-end pr-1 text-muted-foreground hover:text-foreground transition-opacity ${out
            ? "bg-gradient-to-l from-[#d9fdd3] via-[#d9fdd3] dark:from-[#005c4b] dark:via-[#005c4b]"
            : "bg-gradient-to-l from-white via-white dark:from-[#202c33] dark:via-[#202c33]"} ${menu ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}>
          <ChevronDown className="w-4 h-4" />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
            <div role="menu" className={`absolute ${up ? "bottom-full mb-1" : "top-7"} z-30 w-60 rounded-lg border bg-popover text-popover-foreground shadow-lg p-1 text-sm ${out ? "right-0" : "left-0"}`}>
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
                    <div className="flex justify-between px-1 pb-1 mb-1 border-b" aria-label="React">
                      {REACTIONS.map((e) => (
                        <button key={e} role="menuitem" aria-label={`React ${e}`} onClick={() => { setMenu(false); onReact(e); }}
                          className={`h-8 w-8 rounded-full text-lg leading-none hover:bg-accent hover:scale-110 transition-transform ${msg.reaction === e ? "bg-accent" : ""}`}>{e}</button>
                      ))}
                    </div>
                  )}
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
        {sender && <p className={`text-[11px] font-medium ${hasMedia ? "px-2 pt-1" : ""} ${msg.sentBy === "auto" ? "text-violet-600 dark:text-violet-300" : msg.sentBy === "broadcast" || msg.sentBy === "sequence" ? "text-sky-700 dark:text-sky-300" : "text-green-700 dark:text-green-300"}`}>{sender}</p>}
        {quoted !== undefined && (
          <div className="mb-1 rounded-md border-l-4 border-green-500 bg-black/5 dark:bg-white/10 px-2.5 py-1.5 text-xs">
            <p className="font-medium text-green-700 dark:text-green-400">{quoted ? (quoted.direction === "outbound" ? "You" : who) : "Earlier message"}</p>
            <p className="line-clamp-2 text-neutral-600 dark:text-neutral-300">{quoted ? messageText(quoted) : "Not in the loaded history"}</p>
          </div>
        )}
        {hasMedia && <MediaView msg={msg} onOpenImage={onOpenImage} onLoad={onMediaLoad} />}
        {msg.type === "audio" && msg.mediaState === "ready" && <VoiceText key={msg.id} id={msg.id} saved={msg.transcript} onLoad={onMediaLoad} />}
        {msg.type === "location" && msg.body ? <div className="pt-0.5 pb-1"><LocationCard body={msg.body} /></div>
        : msg.type === "contacts" && msg.body && msg.body.includes(" · ") ? (
          <ul className="w-56 max-w-full py-1 pr-6 space-y-1.5">
            {msg.body.split("\n").map((l, i) => { const [n, ph] = l.split(" · "); return (
              <li key={i} className="flex items-center gap-2.5"><span className="w-8 h-8 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0"><Contact className="w-4 h-4" /></span>
                <span className="min-w-0"><span className="block font-medium truncate">{n}</span>{ph && <span className="block text-xs text-neutral-600 dark:text-neutral-300">{ph}</span>}</span></li>
            ); })}
          </ul>
        ) : msg.type === "contacts" && msg.body ? (
          <div className="flex items-center gap-3 w-56 max-w-full py-1 pr-6">
            <span className="w-10 h-10 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0"><Contact className="w-5 h-5" /></span>
            <span className="min-w-0">
              <span className="block font-medium truncate">{msg.body.split("\n")[0]}</span>
              {msg.body.split("\n").slice(1).map((l, i) => <span key={i} className="block text-xs text-neutral-600 dark:text-neutral-300 truncate">{l}</span>)}
            </span>
          </div>
        ) : caption && <p className={`whitespace-pre-wrap break-words ${hasMedia ? "px-2 pt-1.5" : ""}`}>{linkify(caption)}</p>}
        <div className={`flex items-center justify-end gap-1 float-right ml-3 ${hasMedia && !caption ? "mr-1.5 mb-0.5 mt-0.5" : "-mt-0.5 translate-y-0.5"} ${hasMedia ? "pr-1.5" : ""}`}>
          <span className="text-[10px] text-neutral-500 dark:text-neutral-300/70">{clockTime(msg.createdAt)}</span>
          {out && <Ticks status={msg.status} />}
        </div>
        <div className="clear-both" />
        {out && msg.status === "failed" && <p className="text-[11px] text-red-600 dark:text-red-400 pb-0.5 px-1">Not delivered{msg.error ? `: ${msg.error}` : ""}</p>}
        {(msg.reaction || msg.theirReaction) && (
          <div className={`absolute -bottom-3 ${out ? "right-2" : "left-2"} flex gap-0.5`}>
            {[...new Set([msg.theirReaction, msg.reaction].filter(Boolean))].map((e) => (
              <span key={e} title={[msg.theirReaction === e && who, msg.reaction === e && "You"].filter(Boolean).join(" and ")}
                className="h-6 min-w-6 px-1 rounded-full bg-background border shadow-sm text-sm leading-6 text-center">{e}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** A WhatsApp-style voice note: play button, seekable bar with a waveform look, and the time. */
function VoicePlayer({ src, out, onError }: { src: string; out: boolean; onError?: () => void }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1);
  const bars = useMemo(() => Array.from({ length: 32 }, (_, i) => 30 + Math.round(Math.abs(Math.sin(i * 1.7 + src.length) * 55 + Math.sin(i * 0.6) * 15))), [src]);
  const pctDone = dur ? Math.min(1, t / dur) : 0;
  const toggle = () => { const a = ref.current; if (!a) return; if (a.paused) { document.querySelectorAll("audio").forEach((x) => x !== a && x.pause()); void a.play(); } else a.pause(); };
  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = ref.current; if (!a || !dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
  };
  const accent = out ? "bg-[#1fa855]" : "bg-sky-500";
  return (
    <div className="flex items-center gap-2.5 w-64 max-w-full px-2 pt-1.5 pb-0.5">
      <audio ref={ref} src={src} preload="metadata" hidden
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDur(d); }}
        onDurationChange={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDur(d); }}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={(e) => { setPlaying(false); setT(0); e.currentTarget.currentTime = 0; }} onError={onError} />
      <button type="button" onClick={toggle} aria-label={playing ? "Pause voice note" : "Play voice note"}
        className={`h-9 w-9 shrink-0 rounded-full ${accent} text-white flex items-center justify-center shadow-sm hover:brightness-110`}>
        {playing ? <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
          : <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current ml-0.5"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>}
      </button>
      <div className="flex-1 min-w-0">
        <div role="slider" aria-label="Position" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)} tabIndex={0}
          onClick={seek} onKeyDown={(e) => { const a = ref.current; if (!a) return; if (e.key === "ArrowRight") a.currentTime = Math.min(dur, a.currentTime + 2); if (e.key === "ArrowLeft") a.currentTime = Math.max(0, a.currentTime - 2); }}
          className="h-7 flex items-center gap-[2px] cursor-pointer">
          {bars.map((h, i) => (
            <span key={i} className={`flex-1 rounded-full transition-colors ${i / bars.length < pctDone ? accent : "bg-neutral-400/50 dark:bg-neutral-400/40"}`} style={{ height: `${h}%` }} />
          ))}
        </div>
        <div className="flex items-center justify-between text-[10px] text-neutral-500 dark:text-neutral-300/70 tabular-nums -mt-0.5">
          <span>{fmtSecs(playing || t ? t : dur)}</span>
          <button type="button" onClick={() => { const n = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(n); if (ref.current) ref.current.playbackRate = n; }}
            className="rounded-full bg-black/10 dark:bg-white/15 px-1.5 font-semibold hover:bg-black/15" aria-label="Playback speed">{rate}×</button>
        </div>
      </div>
      <span className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center ${out ? "bg-[#1fa855]/15 text-[#1fa855]" : "bg-sky-500/15 text-sky-600"}`}><Mic className="w-4 h-4" /></span>
    </div>
  );
}

/** How WhatsApp will show a file (mirrors lib/whatsapp.ts waKindForFile). */
function sendsAs(f: File): string {
  const m = f.type.toLowerCase(), MB = 1024 * 1024;
  if (m === "image/webp" && f.size <= 500 * 1024) return "Sticker";
  if ((m === "image/jpeg" || m === "image/png") && f.size <= 5 * MB) return "Photo";
  if ((m === "video/mp4" || m === "video/3gpp") && f.size <= 16 * MB) return "Video";
  if (/^audio\/(aac|mp4|mpeg|amr|ogg|x-m4a|m4a)/.test(m) && f.size <= 16 * MB) return /voice-note/.test(f.name) ? "Voice note" : "Audio";
  if (m.startsWith("image/") || m.startsWith("video/") || m.startsWith("audio/")) return "File (WhatsApp can't play this format inline)";
  return "Document";
}

function AttachmentChip({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const visual = file.type.startsWith("image/") || file.type.startsWith("video/") || file.type.startsWith("audio/");
  useEffect(() => { if (!visual) return; const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u); }, [file, visual]);
  const kind = sendsAs(file);
  return (
    <li className="flex items-center gap-3 rounded-xl border bg-muted/40 p-2 pr-2.5">
      {file.type.startsWith("audio/") && url ? (
        <div className="flex-1 min-w-0"><VoicePlayer src={url} out /></div>
      ) : (
        <>
          {url && file.type.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />
          ) : url && file.type.startsWith("video/") ? (
            <video src={url} muted className="w-12 h-12 rounded-lg object-cover bg-black shrink-0" />
          ) : (
            <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0"><FileText className="w-5 h-5 text-muted-foreground" /></div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate">{file.name}</p>
            <p className="text-xs text-muted-foreground truncate">{formatSize(file.size)} · sends as {kind.toLowerCase()}</p>
          </div>
        </>
      )}
      <button onClick={onRemove} aria-label={`Remove ${file.name}`} className="p-1 rounded-full hover:bg-muted text-muted-foreground shrink-0"><X className="w-4 h-4" /></button>
    </li>
  );
}

/** "12.97, 77.59" or a Google Maps link → coordinates. */
export function parseCoords(input: string): { latitude: number; longitude: number } | null {
  const t = decodeURIComponent(input.trim());
  const m = t.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) ?? t.match(/[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)
    ?? t.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ?? t.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const latitude = Number(m[1]), longitude = Number(m[2]);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

function LocationPicker({ onSend, onClose }: { onSend: (l: { latitude: number; longitude: number; name: string; address: string }) => void; onClose: () => void }) {
  const [where, setWhere] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [locating, setLocating] = useState(false);
  const [geoErr, setGeoErr] = useState("");
  const c = parseCoords(where);
  function findMe() {
    setGeoErr("");
    if (!navigator.geolocation) { setGeoErr("This browser can't share its location."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); setWhere(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`); setName((n) => n || "My current location"); },
      (e) => { setLocating(false); setGeoErr(e.code === 1 ? "Location access is blocked. Allow it for this site in your browser, then try again." : "Couldn't get your location. Try again, or paste a Maps link."); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }
  const inp = "w-full h-9 rounded-lg border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
  return (
    <div className="fixed inset-0 z-[80] bg-black/40 flex items-end md:items-center justify-center p-0 md:p-4" onClick={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <form role="dialog" aria-label="Send a location" className="w-full md:max-w-md rounded-t-2xl md:rounded-2xl bg-card shadow-xl p-4 space-y-3" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (c) onSend({ ...c, name: name.trim(), address: address.trim() }); }}>
        <div className="flex items-center gap-2">
          <MapPin className="w-5 h-5 text-red-500" />
          <h2 className="font-semibold flex-1">Send a location</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 rounded-full hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        <button type="button" onClick={findMe} disabled={locating}
          className="w-full flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left hover:bg-muted disabled:opacity-60">
          <span className="w-9 h-9 rounded-full bg-green-500/15 text-green-600 flex items-center justify-center shrink-0">{locating ? <Loader2 className="w-4 h-4 animate-spin" /> : <LocateFixed className="w-4 h-4" />}</span>
          <span className="min-w-0">
            <span className="block text-sm font-medium">{locating ? "Finding you…" : "Use my current location"}</span>
            <span className="block text-xs text-muted-foreground">From this device&apos;s GPS or network</span>
          </span>
        </button>
        {geoErr && <p role="alert" className="text-xs text-red-600">{geoErr}</p>}
        <div className="flex items-center gap-3 text-[11px] uppercase tracking-wide text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Google Maps link or coordinates</span>
          <input className={inp} value={where} onChange={(e) => setWhere(e.target.value)} placeholder="https://maps.google.com/… or 28.6139, 77.2090" />
          <span className={`block text-xs ${where && !c ? "text-amber-600" : "text-muted-foreground"}`}>
            {where && !c ? "Couldn't find coordinates in that. In Google Maps, open the place, then copy the link from the address bar (short share links don't include them), or right-click the pin to copy its coordinates." : c ? `Pin at ${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)}` : "They'll get a map pin they can tap for directions."}
          </span>
        </label>
        <input className={inp} value={name} onChange={(e) => setName(e.target.value)} placeholder="Place name (optional), e.g. Our office" aria-label="Place name" maxLength={200} />
        <input className={inp} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address (optional)" aria-label="Address" maxLength={300} />
        <p className="text-[11px] text-muted-foreground">WhatsApp doesn&apos;t let business apps share a <i>live</i> (moving) location, so this sends a fixed pin. For live location, share it from WhatsApp on your phone.</p>
        {c && <a href={`https://maps.google.com/?q=${c.latitude},${c.longitude}`} target="_blank" rel="noreferrer" className="text-xs text-sky-600 underline">Check it on Google Maps</a>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border px-3 py-1.5 text-sm hover:bg-muted">Cancel</button>
          <button type="submit" disabled={!c} className="rounded-lg bg-green-600 text-white px-3 py-1.5 text-sm font-medium disabled:opacity-50">Send location</button>
        </div>
      </form>
    </div>
  );
}

/** A location message: map-pin card with the place, opening Google Maps. */
function LocationCard({ body }: { body: string }) {
  const lines = body.split("\n");
  const link = lines.find((l) => /^https?:\/\//.test(l)) ?? "";
  const info = lines.filter((l) => l !== link);
  const c = parseCoords(link);
  return (
    <a href={link} target="_blank" rel="noreferrer" className="block w-64 max-w-full rounded-md overflow-hidden bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15">
      <div className="h-24 relative bg-[linear-gradient(135deg,#dbeafe,#dcfce7)] dark:bg-[linear-gradient(135deg,#1e3a5f,#14532d)] [background-image:linear-gradient(rgba(255,255,255,.5)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.5)_1px,transparent_1px),linear-gradient(135deg,#dbeafe,#dcfce7)] [background-size:18px_18px,18px_18px,100%_100%] flex items-center justify-center">
        <MapPin className="w-8 h-8 text-red-500 fill-red-500/20 drop-shadow" />
        {c && <span className="absolute bottom-1 right-1.5 text-[10px] text-neutral-600 dark:text-neutral-300 tabular-nums">{c.latitude.toFixed(4)}, {c.longitude.toFixed(4)}</span>}
      </div>
      <div className="px-2.5 py-2">
        <p className="text-sm font-medium truncate">{info[0] || "Shared location"}</p>
        {info.slice(1).map((l, i) => <p key={i} className="text-xs text-neutral-600 dark:text-neutral-300 line-clamp-2">{l}</p>)}
        <p className="text-xs text-sky-600 dark:text-sky-400 mt-0.5">Open in Google Maps</p>
      </div>
    </a>
  );
}

const fmtSecs = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

/** A private team note in the thread. */
function NoteCard({ msg, author }: { msg: InboxMessage; author: string }) {
  return (
    <div className="flex justify-center my-2">
      <div className="max-w-[85%] md:max-w-[70%] rounded-lg border border-amber-300/70 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-950 dark:text-amber-50 px-3 py-2 text-sm shadow-sm">
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300"><Lock className="w-3 h-3" /> Note by {author} · {clockTime(msg.createdAt)}</p>
        <p className="whitespace-pre-wrap break-words mt-0.5">{(msg.body ?? "").split(/(@[\p{L}]+)/u).map((part, i) => part.startsWith("@") ? <b key={i} className="font-semibold">{part}</b> : part)}</p>
      </div>
    </div>
  );
}

/** Pick a lead to send as a WhatsApp contact card. */
function ContactCardPicker({ onPick, onClose }: { onPick: (leadId: string) => void; onClose: () => void }) {
  const [leads, setLeads] = useState<{ id: string; name: string; phone?: string | null; company: string | null }[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    fetch("/api/pipeline", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then((st: { leads?: { id: string; name: string; phone?: string | null; company: string | null }[] }[]) =>
      setLeads(Array.isArray(st) ? st.flatMap((x) => x.leads ?? []).filter((l) => l.phone) : [])).catch(() => setLeads([]));
  }, []);
  const n = q.trim().toLowerCase();
  const list = (leads ?? []).filter((l) => !n || [l.name, l.phone, l.company].some((v) => (v ?? "").toLowerCase().includes(n))).slice(0, 40);
  return (
    <div className="fixed inset-0 z-[80] bg-black/40 flex items-end md:items-center justify-center p-0 md:p-4" onClick={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div role="dialog" aria-label="Send a contact card" className="w-full md:max-w-md max-h-[80vh] flex flex-col rounded-t-2xl md:rounded-2xl bg-card shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 pt-4 pb-2">
          <h2 className="font-semibold flex-1">Send a contact card</h2>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded-full hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        <p className="px-4 text-xs text-muted-foreground">They can tap it to save the number or start a chat.</p>
        <div className="relative px-4 py-3">
          <Search className="absolute left-7 top-5.5 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, number or company" aria-label="Search contacts"
            className="w-full h-9 pl-9 pr-3 rounded-full bg-muted text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
        <ul className="flex-1 overflow-y-auto px-2 pb-3">
          {leads === null ? <li className="px-3 py-6 text-center text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin inline" /></li>
            : list.length === 0 ? <li className="px-3 py-6 text-center text-sm text-muted-foreground">No contacts with a phone number match.</li>
            : list.map((l) => (
              <li key={l.id}>
                <button onClick={() => onPick(l.id)} className="w-full text-left px-3 py-2 rounded-lg hover:bg-accent">
                  <span className="text-sm font-medium">{l.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">{[l.phone, l.company].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
        </ul>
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
