"use client";

import { w } from "@/lib/words";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Loader2, Plus, X } from "lucide-react";
import { useTeam } from "@/components/auth/use-team";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { LeadCustomFields } from "@/components/pipeline/lead-custom-fields";
import { formatPhone } from "./chat-utils";
import type { ChatConversation } from "./chat-panel";
import { SelectField } from "@/components/ui/select-field";
import { SocialLeadDialog } from "./social-lead-dialog";

interface Stage { id: string; name: string; color: string }
interface FullLead {
  id: string; name: string; company: string | null; phone: string | null; email: string | null;
  value: number; stageId: string; assignedTo: string | null; tags?: string | null; custom?: string | null;
}

const field = "w-full h-8 px-2.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
const parseTags = (raw?: string | null): string[] => { try { return raw ? JSON.parse(raw) : []; } catch { return []; } };

/** Right-hand customer panel for a WhatsApp chat: details, stage, tags, owner. */
export function ContactPanel({ conv, onChanged, onClose }: { conv: ChatConversation; onChanged: () => void | Promise<void>; onClose: () => void }) {
  const leadId = conv.lead?.id ?? null;
  const [lead, setLead] = useState<FullLead | null>(null);
  const [stages, setStages] = useState<Stage[]>([]);
  const [known, setKnown] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const team = useTeam();
  const { isAdmin } = useCurrentUser();
  const [draft, setDraft] = useState({ name: "", company: "", email: "", value: "" });
  const [create, setCreate] = useState({ name: conv.name ?? "", email: "", company: "" });
  const [leadForm, setLeadForm] = useState(false);
  const [noAccess, setNoAccess] = useState(false); // linked to a lead this person can't open (someone else's)
  const social = conv.channel === "instagram" || conv.channel === "messenger";

  const load = useCallback(async () => {
    const [s, t] = await Promise.all([
      fetch("/api/stages", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetch("/api/tags", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ]);
    setStages(s); setKnown(t);
    if (leadId) {
      const r = await fetch(`/api/leads/${leadId}`, { cache: "no-store" }).catch(() => null);
      setNoAccess(r?.status === 404);
      if (r?.ok) {
        const l: FullLead = await r.json();
        setLead(l);
        setDraft({ name: l.name, company: l.company ?? "", email: l.email ?? "", value: l.value ? String(l.value) : "" });
      }
    } else setLead(null);
  }, [leadId]);
  useEffect(() => { setLead(null); setError(""); setSaved(""); setCreate({ name: conv.name ?? "", email: "", company: "" }); load(); }, [load, conv.id, conv.name]);

  async function patch(body: Record<string, unknown>, label = "Saved") {
    if (!leadId) return;
    setBusy(true); setError("");
    const r = await fetch(`/api/leads/${leadId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) { setError((await r?.json().catch(() => null))?.error ?? "Could not save"); return; }
    const l: FullLead = await r.json();
    setLead(l); setSaved(label); setTimeout(() => setSaved(""), 1500);
    onChanged();
    fetch("/api/tags", { cache: "no-store" }).then((x) => (x.ok ? x.json() : [])).then(setKnown).catch(() => {});
  }

  async function createLead() {
    if (!create.name.trim()) { setError("Name is required"); return; }
    setBusy(true); setError("");
    const r = await fetch("/api/leads", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: create.name.trim(), company: create.company, email: create.email, phone: conv.phone || undefined, source: conv.channel === "instagram" ? "instagram" : conv.channel === "messenger" ? "facebook" : "whatsapp", force: true }),
    }).catch(() => null);
    if (!r || !r.ok) { setBusy(false); setError((await r?.json().catch(() => null))?.error ?? w("Could not create lead")); return; }
    const l = await r.json();
    await fetch(`/api/whatsapp/conversations/${conv.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId: l.id }) }).catch(() => {});
    setBusy(false);
    await onChanged();
  }

  const tags = parseTags(lead?.tags);
  function addTag(raw: string) {
    const t = raw.trim().replace(/,$/, "");
    if (!t || tags.some((x) => x.toLowerCase() === t.toLowerCase())) { setTagInput(""); return; }
    setTagInput("");
    patch({ tags: [...tags, t] }, "Tag added");
  }
  const suggestions = known.filter((k) => !tags.some((t) => t.toLowerCase() === k.toLowerCase()) && (!tagInput || k.toLowerCase().includes(tagInput.toLowerCase()))).slice(0, 6);
  const stage = stages.find((s) => s.id === lead?.stageId);
  const label = "text-[11px] uppercase tracking-wide text-muted-foreground mb-1 block";

  return (
    <aside aria-label="Customer details" className="w-full xl:w-80 shrink-0 border-l bg-card flex flex-col min-h-0 h-full fixed inset-y-0 right-0 z-30 max-w-sm shadow-xl xl:static xl:shadow-none xl:max-w-none">
      <div className="px-4 py-3 border-b flex items-center gap-2">
        <h2 className="font-semibold text-sm flex-1">Customer details</h2>
        {saved && <span className="text-xs text-green-600 dark:text-green-400">{saved}</span>}
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
        <button onClick={onClose} aria-label="Close details" className="p-1 rounded-md hover:bg-muted"><X className="w-4 h-4" /></button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {error && <p role="alert" className="text-xs rounded-md bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-3 py-2">{error}</p>}

        {!leadId ? (
          <>
            <div>
              <p className="text-sm font-medium">{conv.name ?? formatPhone(conv.phone)}</p>
              <p className="text-xs text-muted-foreground">{conv.phone ? formatPhone(conv.phone) : conv.handle ? `@${conv.handle}` : "No phone number"} · not in your CRM yet</p>
            </div>
            {social ? (
              <>
                <p className="text-xs text-muted-foreground">Create a lead when this chat turns out to be a real enquiry.</p>
                <button onClick={() => setLeadForm(true)}
                  className="w-full h-9 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5">
                  <Plus className="w-4 h-4" /> Create lead
                </button>
                {leadForm && (
                  <SocialLeadDialog
                    defaults={{ name: conv.name ?? (conv.handle ? `@${conv.handle}` : ""), source: conv.channel === "instagram" ? "instagram" : "facebook", medium: "dm",
                      note: [conv.handle ? `Instagram: @${conv.handle}` : "", [...conv.messages].reverse().find((m) => m.direction === "inbound" && m.body)?.body?.slice(0, 500) ?? ""].filter(Boolean).join("\n") }}
                    onClose={() => setLeadForm(false)}
                    link={{ conversationId: conv.id }}
                    onDone={async (id, created) => {
                      if (created) { setLeadForm(false); await onChanged(); return; }
                      const r = await fetch(`/api/whatsapp/conversations/${conv.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId: id }) }).catch(() => null);
                      if (!r?.ok) { setError("Couldn't link the chat to the lead"); return; }
                      setLeadForm(false); await onChanged();
                    }} />
                )}
              </>
            ) : (
            <div className="space-y-3">
              <div><label className={label} htmlFor="cp-name">Name</label><input id="cp-name" className={field} value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} /></div>
              <div><label className={label} htmlFor="cp-company">Company</label><input id="cp-company" className={field} value={create.company} onChange={(e) => setCreate({ ...create, company: e.target.value })} /></div>
              <div><label className={label} htmlFor="cp-email">Email</label><input id="cp-email" type="email" className={field} value={create.email} onChange={(e) => setCreate({ ...create, email: e.target.value })} /></div>
              <button onClick={createLead} disabled={busy}
                className="w-full h-9 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50 inline-flex items-center justify-center gap-1.5">
                <Plus className="w-4 h-4" /> Add to CRM as a lead
              </button>
            </div>
            )}
          </>
        ) : !lead && noAccess ? (
          <div className="space-y-1">
            <p className="text-sm font-medium">{conv.lead?.name ?? conv.name}</p>
            <p className="text-xs text-muted-foreground">
              This chat is on {team.find((t) => t.id === conv.lead?.assignedTo)?.name ?? "someone else"}&apos;s lead. You can still reply here; the lead&apos;s details are with its owner.
            </p>
          </div>
        ) : !lead ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">{lead.name}</p>
                <p className="text-xs text-muted-foreground">{lead.phone || conv.phone ? formatPhone(lead.phone ?? conv.phone) : conv.handle ? `@${conv.handle}` : conv.channel === "messenger" ? "Messenger" : conv.channel === "instagram" ? "Instagram" : ""}</p>
              </div>
              <Link href={`/crm/leads/${lead.id}`} className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 hover:underline shrink-0">
                Open lead <ExternalLink className="w-3 h-3" />
              </Link>
            </div>

            <div>
              <label className={label} htmlFor="cp-stage">Status</label>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: stage?.color ?? "#94a3b8" }} />
                <SelectField id="cp-stage" className={field} value={lead.stageId} onChange={(e) => patch({ stageId: e.target.value }, "Status updated")}>
                  {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </SelectField>
              </div>
            </div>

            <div>
              <span className={label}>Tags</span>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {tags.length === 0 && <span className="text-xs text-muted-foreground">No tags yet</span>}
                {tags.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs">
                    {t}
                    <button onClick={() => patch({ tags: tags.filter((x) => x !== t) }, "Tag removed")} aria-label={`Remove ${t}`} className="p-0.5 rounded-full hover:bg-indigo-100 dark:hover:bg-indigo-900"><X className="w-3 h-3" /></button>
                  </span>
                ))}
              </div>
              <input aria-label="Add a tag" className={field} placeholder="Add a tag, press Enter" value={tagInput} maxLength={30}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(tagInput); } }} />
              {suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {suggestions.map((k) => (
                    <button key={k} onClick={() => addTag(k)} className="px-2 py-0.5 rounded-full border text-xs text-muted-foreground hover:bg-muted">+ {k}</button>
                  ))}
                </div>
              )}
            </div>

            {isAdmin && team.length > 0 && (
              <div>
                <label className={label} htmlFor="cp-owner">Owner</label>
                <SelectField id="cp-owner" className={field} value={lead.assignedTo ?? ""} onChange={(e) => patch({ assignedTo: e.target.value || null }, "Owner updated")}>
                  <option value="">Unassigned</option>
                  {team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </SelectField>
              </div>
            )}

            <div className="space-y-3 pt-1 border-t">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground pt-3">Contact</p>
              <div><label className={label} htmlFor="cp-n">Name</label><input id="cp-n" className={field} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onBlur={() => draft.name.trim() && draft.name !== lead.name && patch({ name: draft.name.trim() })} /></div>
              <div><label className={label} htmlFor="cp-c">Company</label><input id="cp-c" className={field} value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} onBlur={() => draft.company !== (lead.company ?? "") && patch({ company: draft.company.trim() || null })} /></div>
              <div><label className={label} htmlFor="cp-e">Email</label><input id="cp-e" type="email" className={field} value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} onBlur={() => draft.email !== (lead.email ?? "") && patch({ email: draft.email.trim() || null })} /></div>
              <div><label className={label} htmlFor="cp-v">Deal value (₹)</label><input id="cp-v" inputMode="numeric" className={field} value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value.replace(/[^\d]/g, "") })} onBlur={() => Number(draft.value || 0) !== lead.value && patch({ value: Number(draft.value || 0) })} /></div>
            </div>

            <LeadCustomFields lead={lead} onSaved={(u) => { setLead(u as unknown as FullLead); onChanged(); }} />
          </>
        )}
      </div>
    </aside>
  );
}
