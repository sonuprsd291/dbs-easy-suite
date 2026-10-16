"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageSquare, RefreshCw } from "lucide-react";
import type { WaTemplate } from "@/lib/wa-templates";

const field = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
const btn = "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm hover:bg-muted shrink-0 whitespace-nowrap";
const primary = "inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 shrink-0 whitespace-nowrap";
const tone: Record<string, string> = { APPROVED: "bg-green-500/15 text-green-600", PENDING: "bg-amber-500/15 text-amber-600", REJECTED: "bg-red-500/15 text-red-500" };

export function WhatsAppTemplatesCard() {
  const [items, setItems] = useState<WaTemplate[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [edit, setEdit] = useState<{ name: string; category: string; language: string; body: string; examples: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const r = await fetch("/api/whatsapp/templates", { cache: "no-store" }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setLoading(false);
    if (r?.ok) setItems(d); else { setItems(null); setError(d?.error || "Could not reach WhatsApp"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const vars = edit ? Math.max(0, ...[...edit.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]))) : 0;

  async function submit() {
    if (!edit) return;
    setBusy(true); setError(""); setNote("");
    const r = await fetch("/api/whatsapp/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(edit) }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setBusy(false);
    if (!r?.ok) { setError(d?.error || "Meta rejected the template"); return; }
    setNote(`“${d.name}” was sent to Meta for review (status: ${d.status ?? "PENDING"}). Approval usually takes a few minutes to a day.`);
    setEdit(null); void load();
  }

  return (
    <div className="rounded-xl border bg-card p-5 space-y-4">
      <div className="flex items-start gap-3">
        <MessageSquare className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
        <div className="mr-auto">
          <h2 className="text-base font-semibold">WhatsApp templates</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Templates let you message people first, at any time. Create one here, Meta reviews it, and once it shows Approved you can pick it in automations and on a lead.</p>
        </div>
        <button onClick={load} className={btn} disabled={loading} aria-label="Refresh">{loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}</button>
        {!edit && <button onClick={() => setEdit({ name: "", category: "UTILITY", language: "en", body: "Hi {{1}}, thanks for contacting us. How can we help?", examples: [""] })} className={primary}>New template</button>}
      </div>

      {edit && (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_9rem_5rem]">
            <input className={field} placeholder="template_name (lowercase)" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={100} />
            <select className={field} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
              <option value="UTILITY">Utility</option><option value="MARKETING">Marketing</option></select>
            <input className={field} value={edit.language} onChange={(e) => setEdit({ ...edit, language: e.target.value.trim() })} aria-label="Language code" />
          </div>
          <textarea className={field + " resize-y"} rows={4} maxLength={1024} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          <p className="text-xs text-muted-foreground">Use {"{{1}}"}, {"{{2}}"}… for values filled in per lead (for example the name). Meta needs an example for each.</p>
          {Array.from({ length: vars }, (_, k) => (
            <input key={k} className={field} placeholder={`Example for {{${k + 1}}}, e.g. Rahul`} value={edit.examples[k] ?? ""}
              onChange={(e) => { const ex = [...edit.examples]; ex[k] = e.target.value; setEdit({ ...edit, examples: ex }); }} />
          ))}
          <div className="flex gap-2">
            <button onClick={submit} disabled={busy || !edit.name || !edit.body} className={primary}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Submit to Meta</button>
            <button onClick={() => setEdit(null)} className={btn}>Cancel</button>
          </div>
        </div>
      )}

      {note && <p role="status" className="text-sm text-green-600">{note}</p>}
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      {items && (items.length === 0 ? <p className="text-sm text-muted-foreground">No templates yet.</p> : (
        <ul className="divide-y rounded-lg border">
          {items.map((t) => (
            <li key={t.id} className="p-3 flex items-start gap-3">
              <div className="min-w-0 mr-auto">
                <p className="text-sm font-medium truncate">{t.name} <span className="text-xs text-muted-foreground font-normal">· {t.language} · {t.category.toLowerCase()}</span></p>
                <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-wrap line-clamp-3">{t.body}</p>
              </div>
              <span className={`text-[11px] font-medium rounded-full px-2 py-0.5 shrink-0 ${tone[t.status] ?? "bg-muted text-muted-foreground"}`}>{t.status.toLowerCase()}</span>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
