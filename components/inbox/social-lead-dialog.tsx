"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dropdown } from "@/components/ui/dropdown";
import { useCloseGuard } from "@/components/ui/close-guard";
import { useTeam } from "@/components/auth/use-team";

type Dup = { id: string; name: string; phone: string | null; email: string | null };
export type SocialLeadDefaults = { name: string; note: string; source: "instagram" | "facebook"; medium: "dm" | "comment"; campaign?: string | null };

/**
 * Social inbox: turn a chat or a comment into a lead, only when staff decide it is one.
 * Name and note come pre-filled; the caller links the chat/comment to the lead it gets back.
 */
export function SocialLeadDialog({ defaults, link, onClose, onDone }: {
  defaults: SocialLeadDefaults;
  /** What the new lead is linked to, in the same request (the new owner may be someone else) */
  link: { conversationId?: string; commentId?: string };
  onClose: () => void;
  /** created: the new lead, already linked. Otherwise an existing lead picked from the duplicate warning, for the caller to link */
  onDone: (leadId: string, created: boolean) => Promise<void> | void;
}) {
  const g = useCloseGuard(onClose);
  const team = useTeam();
  const [stages, setStages] = useState<{ id: string; name: string; color?: string }[]>([]);
  const [f, setF] = useState({ name: defaults.name, phone: "", email: "", stageId: "", assignedTo: "", note: defaults.note });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dups, setDups] = useState<Dup[] | null>(null);
  const [blocked, setBlocked] = useState(false); // one open lead per phone: no "Create anyway"

  useEffect(() => {
    fetch("/api/stages", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then((s: { id: string; name: string; color?: string }[]) => {
      setStages(s);
      setF((x) => (x.stageId || !s[0] ? x : { ...x, stageId: s[0].id }));
    }).catch(() => {});
  }, []);

  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setDups(null); setBlocked(false); setError(""); };

  async function finish(leadId: string, created: boolean) {
    setBusy(true);
    try { await onDone(leadId, created); } finally { setBusy(false); }
  }

  async function create(force = false) {
    if (!f.name.trim()) { setError("Name is required"); return; }
    setBusy(true); setError("");
    const r = await fetch("/api/leads", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: f.name.trim(), phone: f.phone.trim() || undefined, email: f.email.trim() || undefined,
        stageId: f.stageId || undefined, assignedTo: f.assignedTo || undefined, note: f.note.trim() || undefined,
        source: defaults.source, utmSource: defaults.source, utmMedium: defaults.medium, utmCampaign: defaults.campaign || undefined, force,
        linkConversationId: link.conversationId, linkCommentId: link.commentId,
      }),
    }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r?.status === 409 && Array.isArray(d.duplicates)) { setBusy(false); setDups(d.duplicates); setBlocked(!!d.blocked); setError(d.error || ""); return; }
    if (!r?.ok || !d.id) { setBusy(false); setError(d.error || "Could not create the lead"); return; }
    setBusy(false);
    await finish(d.id, true);
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4 fade-in-fast" onClick={g.request}>
      <div {...g.track} role="dialog" aria-label="Create lead" className="pop-in w-full max-w-md bg-card rounded-xl shadow-2xl border max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        {g.bar && <div className="p-3 pb-0">{g.bar}</div>}
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div>
            <h2 className="font-semibold">Create lead</h2>
            <p className="text-xs text-muted-foreground">From {defaults.source === "instagram" ? "Instagram" : "Facebook"} {defaults.medium === "dm" ? "chat" : "comment"}</p>
          </div>
          <Button data-no-dirty variant="ghost" size="icon" className="h-7 w-7" onClick={g.request} aria-label="Close"><X className="w-4 h-4" /></Button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto">
          <div className="space-y-1.5"><Label htmlFor="sl-name">Name</Label><Input id="sl-name" autoFocus value={f.name} maxLength={120} onChange={(e) => set("name", e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="sl-phone">Phone</Label><Input id="sl-phone" type="tel" value={f.phone} maxLength={40} placeholder="If they shared it" onChange={(e) => set("phone", e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="sl-email">Email</Label><Input id="sl-email" type="email" value={f.email} maxLength={120} onChange={(e) => set("email", e.target.value)} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Stage</Label>
              <Dropdown aria-label="Stage" value={f.stageId} onChange={(v) => set("stageId", v)} options={stages.map((s) => ({ value: s.id, label: s.name, color: s.color }))} />
            </div>
            <div className="space-y-1.5"><Label>Owner</Label>
              <Dropdown aria-label="Owner" value={f.assignedTo} onChange={(v) => set("assignedTo", v)} options={[{ value: "", label: "Auto / unassigned" }, ...team.map((t) => ({ value: t.id, label: t.name }))]} />
            </div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="sl-note">Note</Label><Textarea id="sl-note" rows={3} value={f.note} maxLength={5000} onChange={(e) => set("note", e.target.value)} /></div>

          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          {dups && (
            <div className="rounded-lg border p-3 space-y-2 text-sm">
              {dups.length > 0 && <p className="text-xs text-muted-foreground">Link this {defaults.medium === "dm" ? "chat" : "comment"} to the lead you already have:</p>}
              {dups.map((l) => (
                <div key={l.id} className="flex items-center gap-2">
                  <div className="flex-1 min-w-0"><p className="font-medium truncate">{l.name}</p><p className="text-xs text-muted-foreground truncate">{[l.phone, l.email].filter(Boolean).join(" · ")}</p></div>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => finish(l.id, false)}>Link to this lead</Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t">
          <Button data-no-dirty variant="ghost" onClick={g.request}>Cancel</Button>
          {dups && !blocked && <Button variant="outline" disabled={busy} onClick={() => create(true)}>Create anyway</Button>}
          <Button disabled={busy || !!dups} onClick={() => create(false)}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Create lead</Button>
        </div>
      </div>
    </div>
  );
}
