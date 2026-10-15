"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Trash2, ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { fullDate, timeAgo } from "./time";

type Note = { id: string; userId: string | null; userName: string | null; kind: "comment" | "system"; body: string; createdAt: string };

/** Comments + automatic activity (stage moves). Newest first. */
export function LeadActivity({ leadId, refreshKey }: { leadId: string; refreshKey?: unknown }) {
  const { user } = useCurrentUser();
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/leads/${leadId}/comments`, { cache: "no-store" });
      if (r.ok) setNotes(await r.json());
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
        <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : notes.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">No activity yet.</p>
      ) : (
        <ol className="space-y-3">
          {notes.map((n) =>
            n.kind === "system" ? (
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
            )
          )}
        </ol>
      )}
    </div>
  );
}
