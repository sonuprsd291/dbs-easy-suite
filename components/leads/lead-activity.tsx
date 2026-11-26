"use client";

import { RowsSkeleton } from "@/components/ui/skeletons";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Trash2, ArrowRightLeft, MessageCircle, CheckSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { fullDate, timeAgo } from "./time";

type Note = { id: string; userId: string | null; userName: string | null; kind: "comment" | "system"; body: string; createdAt: string };
type Extra = { id: string; at: string; type: "wa-in" | "wa-out" | "task"; text: string };

/** One timeline: comments, automatic activity, WhatsApp messages and tasks. Newest first. */
export function LeadActivity({ leadId, refreshKey }: { leadId: string; refreshKey?: unknown }) {
  const { user } = useCurrentUser();
  const [notes, setNotes] = useState<Note[]>([]);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [r, tasks, convs] = await Promise.all([
        fetch(`/api/leads/${leadId}/comments`, { cache: "no-store" }),
        fetch(`/api/tasks?leadId=${leadId}&status=all`, { cache: "no-store" }).then((x) => (x.ok ? x.json() : [])).catch(() => []),
        fetch(`/api/whatsapp/conversations?leadId=${leadId}`, { cache: "no-store" }).then((x) => (x.ok ? x.json() : [])).catch(() => []),
      ]);
      if (r.ok) setNotes(await r.json());
      const ex: Extra[] = [];
      for (const t of tasks as { id: string; title: string; createdAt: string; done: number; completedAt: string | null; assigneeName: string | null }[]) {
        ex.push({ id: "t" + t.id, at: t.createdAt, type: "task", text: `Task added: ${t.title}${t.assigneeName ? ` (${t.assigneeName})` : ""}` });
        if (t.done && t.completedAt) ex.push({ id: "d" + t.id, at: t.completedAt, type: "task", text: `Task done: ${t.title}` });
      }
      if (convs[0]) {
        const c = await fetch(`/api/whatsapp/conversations/${convs[0].id}?limit=30&peek=1`, { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
        for (const m of ((c?.messages ?? []) as { id: string; direction: string; body: string | null; type: string; createdAt: string; mediaName?: string | null }[]).filter((x) => x.direction !== "note")) {
          ex.push({ id: "m" + m.id, at: m.createdAt, type: m.direction === "inbound" ? "wa-in" : "wa-out", text: m.body || m.mediaName || `[${m.type}]` });
        }
      }
      setExtras(ex);
    } finally { setLoading(false); }
  }, [leadId]);
  useEffect(() => { load(); }, [load, refreshKey]);

  async function post() {
    if (!text.trim() || posting) return;
    setPosting(true); setError("");
    try {
      const r = await fetch(`/api/leads/${leadId}/comments`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: text }),
      });
      if (!r.ok) { setError((await r.json().catch(() => ({}))).error || "Could not post"); return; }
      setText("");
      await load();
    } finally { setPosting(false); }
  }

  async function remove(id: string) {
    setNotes((n) => n.filter((x) => x.id !== id));
    const r = await fetch(`/api/leads/${leadId}/comments/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r || !r.ok) load();
  }

  // One timeline: comments, system events, WhatsApp messages and tasks, newest first
  const feed = [
    ...notes.map((n) => ({ kind: "note" as const, at: n.createdAt, n })),
    ...extras.map((x) => ({ kind: "extra" as const, at: x.at, x })),
  ].sort((a, b) => b.at.localeCompare(a.at)) as ({ kind: "note"; at: string; n: Note } | { kind: "extra"; at: string; x: Extra })[];

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") post(); }}
          rows={3}
          maxLength={5000}
          placeholder="Add a comment — call notes, what the customer said, next steps…"
          className="w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
        />
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Ctrl/⌘ + Enter to post</span>
          <div className="flex items-center gap-3">
            {error && <span className="text-xs text-red-500">{error}</span>}
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700" disabled={!text.trim() || posting} onClick={post}>
              {posting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Comment"}
            </Button>
          </div>
        </div>
      </div>

      {loading ? (
        <RowsSkeleton rows={3} />
      ) : notes.length + extras.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">No activity yet.</p>
      ) : (
        <ol className="space-y-3">
          {feed.map((row) => {
            if (row.kind === "extra") {
              const x = row.x;
              return (
                <li key={x.id} className="flex items-start gap-2 text-xs text-muted-foreground pl-1">
                  {x.type === "task" ? <CheckSquare className="w-3 h-3 shrink-0 mt-0.5" /> : <MessageCircle className={`w-3 h-3 shrink-0 mt-0.5 ${x.type === "wa-in" ? "text-green-600" : ""}`} />}
                  <span className="min-w-0 break-words">
                    {x.type === "wa-in" ? "Customer on WhatsApp: " : x.type === "wa-out" ? "You on WhatsApp: " : ""}
                    <span className={x.type === "task" ? "" : "text-foreground"}>{x.text.slice(0, 220)}</span>
                  </span>
                  <span className="shrink-0" title={fullDate(x.at)}>· {timeAgo(x.at)}</span>
                </li>
              );
            }
            const n = row.n;
            return n.kind === "system" ? (
              <li key={n.id} className="flex items-center gap-2 text-xs text-muted-foreground pl-1">
                <ArrowRightLeft className="w-3 h-3 shrink-0" />
                <span>{n.body}{n.userName ? ` · ${n.userName}` : ""}</span>
                <span title={fullDate(n.createdAt)}>· {timeAgo(n.createdAt)}</span>
              </li>
            ) : (
              <li key={n.id} className="rounded-lg border bg-card p-3 group">
                <div className="flex items-center gap-2 mb-1.5">
                  <div className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center shrink-0">
                    <span className="text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold">{(n.userName ?? "?").charAt(0).toUpperCase()}</span>
                  </div>
                  <span className="text-sm font-medium">{n.userName ?? "Former user"}</span>
                  <span className="text-xs text-muted-foreground" title={fullDate(n.createdAt)}>{timeAgo(n.createdAt)}</span>
                  {(n.userId === user?.id || user?.role === "admin") && (
                    <button onClick={() => remove(n.id)} aria-label="Delete comment"
                      className="ml-auto p-1 rounded text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <p className="text-sm whitespace-pre-wrap break-words">{n.body}</p>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
