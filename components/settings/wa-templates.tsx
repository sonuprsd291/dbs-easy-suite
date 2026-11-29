"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageSquare, Paperclip, RefreshCw, X } from "lucide-react";
import { WA_TEMPLATE_PRESETS, type WaPresetScope } from "@/lib/wa-template-presets";
import type { WaButton, WaTemplate } from "@/lib/wa-templates";
import { SelectField } from "@/components/ui/select-field";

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
  const [library, setLibrary] = useState<WaPresetScope | null>(null);
  const [presetName, setPresetName] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const r = await fetch("/api/whatsapp/templates", { cache: "no-store" }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setLoading(false);
    if (r?.ok) setItems(d); else { setItems(null); setError(d?.error || "Could not reach WhatsApp"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const picked = WA_TEMPLATE_PRESETS.find(item => item.name === presetName);
  const matchesDraft = !!picked && edit?.body === picked.body;
  const vars = edit ? Math.min(10, Math.max(0, ...[...edit.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))) : 0;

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
    setNote(`“${d.name}” was sent to Meta for review (status: ${d.status ?? "PENDING"}). Refresh here to check the review status.`);
    setEdit(null); setPresetName(""); void load();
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
      <div className="flex flex-wrap items-start gap-3">
        <MessageSquare className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
        <div className="mr-auto">
          <h2 className="text-base font-semibold">WhatsApp templates</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Prepare a template and submit it to Meta for review. Approved templates appear in the automation and lead message pickers.</p>
        </div>
        <button onClick={load} className={btn} disabled={loading} aria-label="Refresh">{loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}</button>
        {!edit && <button type="button" onClick={() => { setEdit(blank()); setLibrary(null); }} className={btn}>New template</button>}
      </div>

      {!edit && (
        <div className="space-y-3 rounded-xl border bg-muted/25 p-3 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Ready-made templates</h3>
              <p className="mt-0.5 text-sm text-muted-foreground">Start with a draft that includes sample values for Meta.</p>
            </div>
            <button type="button" className={library ? btn : primary} aria-expanded={!!library}
              onClick={() => setLibrary(library ? null : "crm")}>{library ? "Close library" : "Browse templates"}</button>
          </div>
          {library && (
            <>
              <div className="flex flex-wrap gap-2" aria-label="Template groups">
                {(["crm", "invoice"] as const).map(scope => (
                  <button key={scope} type="button" aria-pressed={library === scope} onClick={() => setLibrary(scope)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium ${library === scope ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300" : "hover:bg-muted"}`}>
                    {scope === "crm" ? "CRM automations" : "Billing notifications"}
                  </button>
                ))}
              </div>
              <ul className="grid gap-2 sm:grid-cols-2">
                {WA_TEMPLATE_PRESETS.filter(item => item.scope === library).map(item => (
                  <li key={item.name} className="flex min-w-0 flex-col items-start gap-2 rounded-lg border bg-card p-3">
                    <div className="flex w-full flex-wrap items-center justify-between gap-1">
                      <h4 className="text-sm font-medium">{item.title}</h4>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{item.category === "UTILITY" ? "Utility" : "Marketing"}</span>
                    </div>
                    <p className="flex-1 text-xs text-muted-foreground">{item.use}</p>
                    <button type="button" className={btn} onClick={() => {
                      setError(""); setNote(""); setPresetName(item.name);
                      setEdit({ ...blank(), name: item.name, category: item.category, body: item.body, examples: item.variables.map(variable => variable.example) });
                    }}>Use template<span className="sr-only"> {item.title}</span></button>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">Use templates with customers who agreed to receive those WhatsApp messages. Meta reviews each submission.</p>
            </>
          )}
        </div>
      )}

      {edit && (
        <div className="space-y-2 rounded-lg border p-3">
          {picked && <p className="text-sm font-medium">{picked.title} <span className="font-normal text-muted-foreground">· Editable draft</span></p>}
          <div className="grid gap-2 sm:grid-cols-[1fr_9rem_5rem]">
            <input className={field} placeholder="template_name (lowercase)" aria-label="Template name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={100} />
            <SelectField className={field} aria-label="Template category" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
              <option value="UTILITY">Utility</option><option value="MARKETING">Marketing</option></SelectField>
            <input className={field} value={edit.language} onChange={(e) => setEdit({ ...edit, language: e.target.value.trim() })} aria-label="Language code" />
          </div>
          <div className="grid gap-2 sm:grid-cols-[9rem_1fr]">
            <SelectField className={field} aria-label="Header" value={edit.headerFormat} onChange={(e) => setEdit({ ...edit, headerFormat: e.target.value, file: null })}>
              <option value="NONE">No header</option><option value="TEXT">Text header</option><option value="IMAGE">Image header</option>
              <option value="VIDEO">Video header</option><option value="DOCUMENT">PDF header</option></SelectField>
            {edit.headerFormat === "TEXT" && <input className={field} placeholder="Header text (max 60 characters)" maxLength={60} value={edit.headerText} onChange={(e) => setEdit({ ...edit, headerText: e.target.value })} />}
            {accept[edit.headerFormat] && (
              <label className={btn + " cursor-pointer justify-start min-w-0"}>
                <Paperclip className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{edit.file ? edit.file.name : `Choose ${edit.headerFormat === "DOCUMENT" ? "PDF" : edit.headerFormat.toLowerCase()}…`}</span>
                <input type="file" hidden accept={accept[edit.headerFormat]} onChange={(e) => setEdit({ ...edit, file: e.target.files?.[0] ?? null })} />
              </label>
            )}
          </div>
          {accept[edit.headerFormat] && <p className="text-xs text-muted-foreground">This file is shown to Meta as the example and then sent with every message from this template.</p>}
          <textarea className={field + " resize-y"} rows={4} maxLength={1024} aria-label="Template message" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          <p className="text-xs text-muted-foreground">Use {"{{1}}"}, {"{{2}}"}… for values filled in per lead (for example the name). Meta needs an example for each.</p>
          {Array.from({ length: vars }, (_, k) => (
            <label key={k} className="block space-y-1 text-sm">
              <span>{matchesDraft ? picked.variables[k]?.label : "Sample value"} · { `{{${k + 1}}}` }</span>
              <input className={field} maxLength={100} value={edit.examples[k] ?? ""}
                onChange={(e) => { const ex = [...edit.examples]; ex[k] = e.target.value; setEdit({ ...edit, examples: ex }); }} />
            </label>
          ))}
          {picked && (
            <div className="rounded-lg bg-muted/50 p-3 text-sm space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Preview with sample values</p>
              <p className="whitespace-pre-wrap break-words">{edit.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (token, position: string) => edit.examples[Number(position) - 1]?.trim() || token)}</p>
            </div>
          )}
          <input className={field} placeholder="Footer (optional, max 60 characters)" maxLength={60} value={edit.footer} onChange={(e) => setEdit({ ...edit, footer: e.target.value })} />
          {edit.buttons.map((b, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[9rem_1fr_1fr_auto]">
              <SelectField className={field} aria-label="Button type" value={b.type} onChange={(e) => setBtn(i, { type: e.target.value as WaButton["type"] })}>
                <option value="QUICK_REPLY">Quick reply</option><option value="URL">Open link</option><option value="PHONE_NUMBER">Call number</option></SelectField>
              <input className={field} placeholder="Button text (max 25)" maxLength={25} value={b.text} onChange={(e) => setBtn(i, { text: e.target.value })} />
              {b.type === "URL" ? <input className={field} placeholder="https://…" value={b.url ?? ""} onChange={(e) => setBtn(i, { url: e.target.value })} />
                : b.type === "PHONE_NUMBER" ? <input className={field} placeholder="+91…" value={b.phone ?? ""} onChange={(e) => setBtn(i, { phone: e.target.value })} /> : <span />}
              <button onClick={() => setEdit({ ...edit, buttons: edit.buttons.filter((_, j) => j !== i) })} className={btn} aria-label="Remove button"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          {edit.buttons.length < 3 && <button type="button" onClick={() => setEdit({ ...edit, buttons: [...edit.buttons, { type: "QUICK_REPLY", text: "" }] })} className="text-xs text-indigo-500 hover:underline">+ Add button</button>}
          <div className="flex gap-2">
            <button onClick={submit} disabled={busy || !edit.name || !edit.body || Array.from({ length: vars }, (_, k) => edit.examples[k]?.trim()).some(value => !value) || (!!accept[edit.headerFormat] && !edit.file)} className={primary}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Submit to Meta</button>
            <button type="button" disabled={busy} onClick={() => { setEdit(null); setPresetName(""); }} className={btn}>Cancel</button>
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
