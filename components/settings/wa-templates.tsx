"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageSquare, Paperclip, RefreshCw, X } from "lucide-react";
import type { WaButton, WaTemplate } from "@/lib/wa-templates";

const field = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
const btn = "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm hover:bg-muted shrink-0 whitespace-nowrap";
const primary = "inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 shrink-0 whitespace-nowrap";
type Edit = { name: string; category: string; language: string; body: string; examples: string[]; headerFormat: string; headerText: string; footer: string; buttons: WaButton[]; file: File | null };
const blank = (): Edit => ({ name: "", category: "UTILITY", language: "en", body: "Hi {{1}}, thanks for contacting us. How can we help?", examples: [""], headerFormat: "NONE", headerText: "", footer: "", buttons: [], file: null });
const accept: Record<string, string> = { IMAGE: "image/jpeg,image/png", VIDEO: "video/mp4", DOCUMENT: "application/pdf" };
const tone: Record<string, string> = { APPROVED: "bg-green-500/15 text-green-600", PENDING: "bg-amber-500/15 text-amber-600", REJECTED: "bg-red-500/15 text-red-500" };

export function WhatsAppTemplatesCard() {
  const [items, setItems] = useState<WaTemplate[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [edit, setEdit] = useState<Edit | null>(null);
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
    const { file, ...data } = edit;
    const fd = new FormData();
    fd.append("data", JSON.stringify(data));
    if (file) fd.append("file", file);
    const r = await fetch("/api/whatsapp/templates", { method: "POST", body: fd }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setBusy(false);
    if (!r?.ok) { setError(d?.error || "Meta rejected the template"); return; }
    setNote(`“${d.name}” was sent to Meta for review (status: ${d.status ?? "PENDING"}). Approval usually takes a few minutes to a day.`);
    setEdit(null); void load();
  }

  async function replaceMedia(t: WaTemplate, file: File | undefined) {
    if (!file) return;
    setError(""); setNote("");
    const fd = new FormData();
    fd.append("name", t.name); fd.append("language", t.language); fd.append("format", t.headerFormat); fd.append("file", file);
    const r = await fetch("/api/whatsapp/templates/media", { method: "POST", body: fd }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    if (!r?.ok) { setError(d?.error || "Could not save the file"); return; }
    setNote(`Saved the ${t.headerFormat.toLowerCase()} for “${t.name}”. It is sent with every message from this template.`);
    void load();
  }
  const setBtn = (i: number, b: Partial<WaButton>) => edit && setEdit({ ...edit, buttons: edit.buttons.map((x, j) => (j === i ? { ...x, ...b } : x)) });

  return (
    <div className="rounded-xl border bg-card p-5 space-y-4">
      <div className="flex items-start gap-3">
        <MessageSquare className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
        <div className="mr-auto">
          <h2 className="text-base font-semibold">WhatsApp templates</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Templates let you message people first, at any time. Create one here, Meta reviews it, and once it shows Approved you can pick it in automations and on a lead.</p>
        </div>
        <button onClick={load} className={btn} disabled={loading} aria-label="Refresh">{loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}</button>
        {!edit && <button onClick={() => setEdit(blank())} className={primary}>New template</button>}
      </div>

      {edit && (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_9rem_5rem]">
            <input className={field} placeholder="template_name (lowercase)" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={100} />
            <select className={field} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
              <option value="UTILITY">Utility</option><option value="MARKETING">Marketing</option></select>
            <input className={field} value={edit.language} onChange={(e) => setEdit({ ...edit, language: e.target.value.trim() })} aria-label="Language code" />
          </div>
          <div className="grid gap-2 sm:grid-cols-[9rem_1fr]">
            <select className={field} aria-label="Header" value={edit.headerFormat} onChange={(e) => setEdit({ ...edit, headerFormat: e.target.value, file: null })}>
              <option value="NONE">No header</option><option value="TEXT">Text header</option><option value="IMAGE">Image header</option>
              <option value="VIDEO">Video header</option><option value="DOCUMENT">PDF header</option></select>
            {edit.headerFormat === "TEXT" && <input className={field} placeholder="Header text (max 60 characters)" maxLength={60} value={edit.headerText} onChange={(e) => setEdit({ ...edit, headerText: e.target.value })} />}
            {accept[edit.headerFormat] && (
              <label className={btn + " cursor-pointer justify-start min-w-0"}>
                <Paperclip className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{edit.file ? edit.file.name : `Choose ${edit.headerFormat === "DOCUMENT" ? "PDF" : edit.headerFormat.toLowerCase()}…`}</span>
                <input type="file" hidden accept={accept[edit.headerFormat]} onChange={(e) => setEdit({ ...edit, file: e.target.files?.[0] ?? null })} />
              </label>
            )}
          </div>
          {accept[edit.headerFormat] && <p className="text-xs text-muted-foreground">This file is shown to Meta as the example and then sent with every message from this template.</p>}
          <textarea className={field + " resize-y"} rows={4} maxLength={1024} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          <p className="text-xs text-muted-foreground">Use {"{{1}}"}, {"{{2}}"}… for values filled in per lead (for example the name). Meta needs an example for each.</p>
          {Array.from({ length: vars }, (_, k) => (
            <input key={k} className={field} placeholder={`Example for {{${k + 1}}}, e.g. Rahul`} value={edit.examples[k] ?? ""}
              onChange={(e) => { const ex = [...edit.examples]; ex[k] = e.target.value; setEdit({ ...edit, examples: ex }); }} />
          ))}
          <input className={field} placeholder="Footer (optional, max 60 characters)" maxLength={60} value={edit.footer} onChange={(e) => setEdit({ ...edit, footer: e.target.value })} />
          {edit.buttons.map((b, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[9rem_1fr_1fr_auto]">
              <select className={field} aria-label="Button type" value={b.type} onChange={(e) => setBtn(i, { type: e.target.value as WaButton["type"] })}>
                <option value="QUICK_REPLY">Quick reply</option><option value="URL">Open link</option><option value="PHONE_NUMBER">Call number</option></select>
              <input className={field} placeholder="Button text (max 25)" maxLength={25} value={b.text} onChange={(e) => setBtn(i, { text: e.target.value })} />
              {b.type === "URL" ? <input className={field} placeholder="https://…" value={b.url ?? ""} onChange={(e) => setBtn(i, { url: e.target.value })} />
                : b.type === "PHONE_NUMBER" ? <input className={field} placeholder="+91…" value={b.phone ?? ""} onChange={(e) => setBtn(i, { phone: e.target.value })} /> : <span />}
              <button onClick={() => setEdit({ ...edit, buttons: edit.buttons.filter((_, j) => j !== i) })} className={btn} aria-label="Remove button"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          {edit.buttons.length < 3 && <button type="button" onClick={() => setEdit({ ...edit, buttons: [...edit.buttons, { type: "QUICK_REPLY", text: "" }] })} className="text-xs text-indigo-500 hover:underline">+ Add button</button>}
          <div className="flex gap-2">
            <button onClick={submit} disabled={busy || !edit.name || !edit.body || (!!accept[edit.headerFormat] && !edit.file)} className={primary}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Submit to Meta</button>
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
                {t.headerFormat !== "NONE" && <p className="text-xs mt-0.5 font-medium">{t.headerFormat === "TEXT" ? t.headerText : `${t.headerFormat === "DOCUMENT" ? "PDF" : t.headerFormat.toLowerCase()} header`}</p>}
                <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-wrap line-clamp-3">{t.body}</p>
                {t.footer && <p className="text-[11px] text-muted-foreground/80 mt-0.5">{t.footer}</p>}
                {t.buttons.length > 0 && <p className="text-[11px] text-indigo-500 mt-1">{t.buttons.map((b) => b.text).join("  ·  ")}</p>}
                {accept[t.headerFormat] && (
                  <label className={`text-xs mt-1 inline-flex items-center gap-1 cursor-pointer hover:underline ${t.mediaSaved ? "text-muted-foreground" : "text-amber-600 font-medium"}`}>
                    <Paperclip className="w-3 h-3" />{t.mediaSaved ? `Sends: ${t.mediaName} · replace` : t.mediaName ? `${t.mediaName} is unavailable · re-upload` : "Upload the file to send (required)"}
                    <input type="file" hidden accept={accept[t.headerFormat]} onChange={(e) => { void replaceMedia(t, e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                )}
              </div>
              <span className={`text-[11px] font-medium rounded-full px-2 py-0.5 shrink-0 ${tone[t.status] ?? "bg-muted text-muted-foreground"}`}>{t.status.toLowerCase()}</span>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
