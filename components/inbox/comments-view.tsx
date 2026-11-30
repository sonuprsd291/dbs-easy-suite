"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, CheckCircle2, ExternalLink, Eye, EyeOff, Loader2, MessageCircle, RotateCcw, Send, UserPlus } from "lucide-react";
import { toast } from "@/lib/toast";
import { FacebookIcon, InstagramIcon } from "./channel-icons";
import { avatarColor, initial, listTime } from "./chat-utils";
import { LinkLeadMenu } from "./link-lead-menu";
import { SocialLeadDialog } from "./social-lead-dialog";

type Comment = {
  id: string; platform: "instagram" | "facebook"; commentId: string; parentId: string | null; postId: string | null; postUrl: string | null; postText: string | null;
  fromId: string | null; fromName: string | null; fromHandle: string | null; text: string | null; direction: "inbound" | "outbound";
  status: "open" | "done"; hidden: number; repliedAt: string | null; leadId: string | null; createdAt: string; sentByName: string | null;
};
type Status = "open" | "done" | "all";

const PlatformMark = ({ p, className = "w-3.5 h-3.5" }: { p: Comment["platform"]; className?: string }) =>
  p === "instagram" ? <InstagramIcon className={`${className} text-pink-600`} /> : <FacebookIcon className={`${className} text-blue-600`} />;
const who = (c: Comment) => c.fromName || (c.fromHandle ? `@${c.fromHandle}` : "Someone");

/** Inbox → Comments: comments on your Instagram and Facebook posts, with public replies, private replies (DM), hide and lead */
export function CommentsView({ tabs, onChanged }: { tabs: React.ReactNode; onChanged?: (open: number) => void }) {
  const [rows, setRows] = useState<Comment[] | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [status, setStatus] = useState<Status>("open");
  const [platform, setPlatform] = useState<"" | Comment["platform"]>("");
  const [sel, setSel] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await fetch(`/api/social/comments?status=all${platform ? `&platform=${platform}` : ""}`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const d = await r.json();
    setAllowed(d.allowed !== false); setRows(d.comments ?? []); onChanged?.(d.open ?? 0);
  }, [platform, onChanged]);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 15000); return () => clearInterval(t); }, [load]);

  // The one you have open stays in the list after you answer it, until you pick another
  const inbound = useMemo(() => (rows ?? []).filter((c) => c.direction === "inbound" && (status === "all" || c.status === status || c.id === sel)), [rows, status, sel]);
  const current = inbound.find((c) => c.id === sel) ?? null;
  const replies = useMemo(() => (rows ?? []).filter((c) => current && c.parentId === current.commentId), [rows, current]);

  return (
    <>
      <div className={`${sel ? "hidden md:flex" : "flex"} w-full md:w-80 lg:w-96 shrink-0 border-r flex-col h-full bg-card`}>
        <div className="px-4 pt-4 pb-3 space-y-3 border-b">
          <h1 className="font-semibold text-lg">Social inbox</h1>
          {tabs}
          <div className="flex items-center gap-1.5">
            {([["open", "To answer"], ["done", "Done"], ["all", "All"]] as const).map(([k, label]) => (
              <button key={k} onClick={() => setStatus(k)} aria-pressed={status === k}
                className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${status === k ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>
            ))}
            <span className="ml-auto flex gap-1">
              {(["", "instagram", "facebook"] as const).map((p) => (
                <button key={p || "all"} onClick={() => setPlatform(p)} aria-pressed={platform === p} title={p ? (p === "instagram" ? "Instagram" : "Facebook") : "Both"}
                  className={`h-7 min-w-7 px-1.5 rounded-lg border grid place-items-center text-xs ${platform === p ? "border-foreground/60 bg-muted font-medium" : "text-muted-foreground hover:bg-muted"}`}>
                  {p ? <PlatformMark p={p} /> : "All"}
                </button>
              ))}
            </span>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {!allowed ? <Empty title="Comments are handled by admins and managers" /> : rows === null ? <div className="p-4 space-y-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-14 rounded-lg" />)}</div>
            : inbound.length === 0 ? <Empty title={status === "open" ? "No comments waiting" : "No comments yet"} hint="New comments on your Instagram and Facebook posts appear here." />
            : inbound.map((c) => (
              <button key={c.id} onClick={() => setSel(c.id)} className={`w-full flex gap-3 px-4 py-3 text-left border-b border-border/40 transition-colors ${sel === c.id ? "bg-accent" : "hover:bg-muted/60"}`}>
                <span className={`relative w-10 h-10 rounded-full grid place-items-center text-white font-medium shrink-0 ${avatarColor(c.fromId ?? c.id)}`}>
                  {initial(who(c).replace(/^@/, ""))}<span className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-card grid place-items-center ring-2 ring-card"><PlatformMark p={c.platform} className="w-3 h-3" /></span>
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`text-sm truncate ${c.status === "open" ? "font-semibold" : "font-medium"}`}>{who(c)}</span>
                    <span className="text-[11px] text-muted-foreground shrink-0">{listTime(c.createdAt)}</span>
                  </span>
                  <span className={`block text-[13px] line-clamp-2 ${c.hidden ? "text-muted-foreground line-through" : c.status === "open" ? "text-foreground" : "text-muted-foreground"}`}>{c.text}</span>
                  <span className="flex items-center gap-2 mt-0.5 text-[11px] text-muted-foreground">
                    {c.postText && <span className="truncate">on &ldquo;{c.postText.slice(0, 40)}&rdquo;</span>}
                    {c.status === "done" && <span className="ml-auto inline-flex items-center gap-0.5 text-green-600 shrink-0"><Check className="w-3 h-3" />{c.repliedAt ? "Replied" : "Done"}</span>}
                  </span>
                </span>
              </button>
            ))}
        </div>
      </div>

      <div className={`${sel ? "flex" : "hidden md:flex"} flex-1 flex-col min-w-0 h-full bg-muted/20`}>
        {!current ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <div className="w-20 h-20 rounded-full bg-pink-50 dark:bg-pink-950/40 grid place-items-center mb-5"><MessageCircle className="w-9 h-9 text-pink-600" /></div>
            <h2 className="font-semibold text-lg mb-1">Comments on your posts</h2>
            <p className="text-sm text-muted-foreground max-w-xs">Pick a comment to reply publicly, answer privately by DM, hide it, or add the person as a lead.</p>
          </div>
        ) : <Thread key={current.id} c={current} replies={replies} onBack={() => setSel(null)} onChanged={load} />}
      </div>
    </>
  );
}

function Empty({ title, hint }: { title: string; hint?: string }) {
  return <div className="flex flex-col items-center justify-center text-center px-6 py-16"><MessageCircle className="w-8 h-8 text-muted-foreground mb-3 opacity-50" /><p className="text-sm font-medium">{title}</p>{hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}</div>;
}

function Thread({ c, replies, onBack, onChanged }: { c: Comment; replies: Comment[]; onBack: () => void; onChanged: () => Promise<void> | void }) {
  const [mode, setMode] = useState<"reply" | "private">("reply");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [dmChat, setDmChat] = useState<string | null>(null);
  const [leadForm, setLeadForm] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const firstName = who(c).replace(/^@/, "").split(" ")[0];

  async function act(action: string, body: Record<string, unknown> = {}) {
    setBusy(action); setErr("");
    const r = await fetch(`/api/social/comments/${c.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    if (!r?.ok) { setErr(d.error || "Something went wrong"); return null; }
    await onChanged();
    return d;
  }
  async function send() {
    if (!text.trim()) return;
    const d = await act(mode === "reply" ? "reply" : "private", { text });
    if (!d) return;
    setText("");
    if (mode === "private") { setDmChat(d.conversationId ?? null); toast("Sent as a DM. The chat continues in Chats."); } else toast("Reply posted");
  }

  return (
    <>
      <div className="px-3 md:px-4 py-2.5 border-b bg-card flex items-center gap-2">
        <button onClick={onBack} className="md:hidden p-1.5 -ml-1 rounded-full hover:bg-muted" aria-label="Back to comments"><ArrowLeft className="w-5 h-5" /></button>
        <PlatformMark p={c.platform} className="w-4 h-4" />
        <p className="text-sm font-semibold truncate flex-1 min-w-0">{who(c)}{c.fromHandle && c.fromName !== `@${c.fromHandle}` && <span className="font-normal text-muted-foreground"> @{c.fromHandle}</span>}</p>
        {c.leadId ? (
          <Link href={`/crm/leads/${c.leadId}`} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium hover:bg-muted">Open lead <ExternalLink className="w-3 h-3" /></Link>
        ) : (
          <>
            <button onClick={() => setLeadForm(true)} disabled={!!busy} title="Create a lead from this person"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium hover:bg-muted disabled:opacity-50">
              {busy === "link" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />} <span className="hidden sm:inline">Create lead</span>
            </button>
            <LinkLeadMenu phone="" onPick={async (leadId) => { if (await act("link", { leadId })) toast("Linked to the lead"); }} />
          </>
        )}
        {leadForm && (
          <SocialLeadDialog
            defaults={{ name: who(c), source: c.platform, medium: "comment", note: `Commented: "${(c.text ?? "").slice(0, 300)}"${c.postUrl ? `\nOn: ${c.postUrl}` : ""}` }}
            onClose={() => setLeadForm(false)}
            link={{ commentId: c.id }}
            onDone={async (leadId, created) => {
              if (created) { setLeadForm(false); toast("Lead created"); await onChanged(); return; }
              if (await act("link", { leadId })) { setLeadForm(false); toast("Linked to the lead"); }
            }} />
        )}
        <button onClick={() => act(c.hidden ? "unhide" : "hide")} disabled={!!busy} title={c.hidden ? "Show it on the post again" : "Hide it from everyone except them"}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium hover:bg-muted disabled:opacity-50">
          {busy === "hide" || busy === "unhide" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : c.hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />} <span className="hidden lg:inline">{c.hidden ? "Unhide" : "Hide"}</span>
        </button>
        <button onClick={() => act(c.status === "open" ? "done" : "open")} disabled={!!busy} title={c.status === "open" ? "Mark as handled" : "Move back to To answer"}
          className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium hover:bg-muted disabled:opacity-50 ${c.status === "open" ? "text-green-700 dark:text-green-400" : ""}`}>
          {c.status === "open" ? <CheckCircle2 className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />} <span className="hidden lg:inline">{c.status === "open" ? "Done" : "Reopen"}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
        {(c.postText || c.postUrl) && (
          <div className="rounded-xl border bg-card p-3 text-sm max-w-xl">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1 flex items-center gap-1.5"><PlatformMark p={c.platform} className="w-3 h-3" /> Your post</p>
            {c.postText && <p className="line-clamp-3 text-muted-foreground">{c.postText}</p>}
            {c.postUrl && <a href={c.postUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline">View post <ExternalLink className="w-3 h-3" /></a>}
          </div>
        )}
        <div className="flex gap-2.5 max-w-xl">
          <span className={`w-8 h-8 rounded-full grid place-items-center text-white text-sm font-medium shrink-0 ${avatarColor(c.fromId ?? c.id)}`}>{initial(who(c).replace(/^@/, ""))}</span>
          <div className={`rounded-2xl rounded-tl-sm bg-card border px-3.5 py-2 text-sm ${c.hidden ? "opacity-60" : ""}`}>
            <p className="text-xs font-medium mb-0.5">{who(c)} {c.hidden ? <span className="text-muted-foreground font-normal">· hidden</span> : null}</p>
            <p className="whitespace-pre-wrap break-words">{c.text}</p>
            <p className="text-[11px] text-muted-foreground mt-1">{new Date(c.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
          </div>
        </div>
        {replies.map((r) => (
          <div key={r.id} className="flex gap-2.5 max-w-xl ml-10">
            <div className="rounded-2xl rounded-tl-sm bg-indigo-50 dark:bg-indigo-950/50 px-3.5 py-2 text-sm">
              <p className="text-xs font-medium mb-0.5">{r.direction === "outbound" ? `${r.fromName ?? "You"}${r.sentByName ? ` · by ${r.sentByName}` : ""}` : who(r)}</p>
              <p className="whitespace-pre-wrap break-words">{r.text}</p>
              <p className="text-[11px] text-muted-foreground mt-1">{listTime(r.createdAt)}</p>
            </div>
          </div>
        ))}
        {dmChat !== null && <p className="text-xs text-muted-foreground ml-10">Sent privately. Their reply will arrive in <span className="font-medium">Chats</span>.</p>}
      </div>

      <div className="border-t bg-card px-3 md:px-4 py-3 shrink-0">
        <div className="flex items-center gap-1 mb-2" role="tablist" aria-label="Reply type">
          {([["reply", "Reply publicly"], ["private", "Reply by DM"]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setTimeout(() => ta.current?.focus(), 0); }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${mode === k ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>
          ))}
        </div>
        {err && <p role="alert" className="mb-2 text-xs rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-3 py-2">{err}</p>}
        <div className="flex items-end gap-2">
          <textarea ref={ta} value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label={mode === "reply" ? "Public reply" : "Private message"}
            placeholder={mode === "reply" ? `Reply to ${firstName} under the post` : `Message ${firstName} privately (one DM per comment, within 7 days)`}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
            className="flex-1 resize-none rounded-2xl border bg-background px-4 py-2.5 text-sm max-h-36 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <button onClick={send} disabled={!text.trim() || !!busy} aria-label="Send reply" className="h-10 w-10 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white grid place-items-center shrink-0 disabled:opacity-40">
            {busy === "reply" || busy === "private" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
        <p className="hidden md:block text-[11px] text-muted-foreground mt-1.5 pl-1">{mode === "reply" ? "Everyone can see public replies." : "Only they see it. The conversation continues in Chats."}</p>
      </div>
    </>
  );
}
