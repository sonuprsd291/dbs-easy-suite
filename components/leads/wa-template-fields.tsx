"use client";

import { useEffect, useState } from "react";
import { presetAutomationValues, type WaPresetScope } from "@/lib/wa-template-presets";
import type { WaTemplate } from "@/lib/wa-templates";
import { SelectField } from "@/components/ui/select-field";

type Loaded = { list: WaTemplate[] | null; error: string };
let cache: Promise<Loaded> | null = null;
let loadedAt = 0;
function loadWa(fresh = false) {
  if (fresh || !cache || Date.now() - loadedAt > 30_000) {
    loadedAt = Date.now();
    cache = fetch("/api/whatsapp/templates", { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        return r.ok && Array.isArray(j) ? { list: j as WaTemplate[], error: "" } : { list: null, error: (j && typeof j.error === "string" && j.error) || `The server answered ${r.status}` };
      })
      .catch(() => ({ list: null, error: "Couldn't reach the server" }));
    // A failure isn't kept, so the next picker (or Try again) asks Meta again
    void cache.then((x) => { if (!x.list) cache = null; });
  }
  return cache;
}

export type WaTpl = { name: string; language: string; params: string[] };

/** A template can go out once it has a name and every {{n}} has a value (blank values read as "Hi ," on the customer's phone). */
export const tplReady = (t: WaTpl) => !!t.name && t.params.every((p) => p.trim() !== "");

/** Pick an approved WhatsApp template and fill its values. Falls back to typing the name if the list can't be loaded. */
/** One-click values for a template's {{n}}: filled in for each customer when it's sent */
const QUICK = [
  { label: "First name", v: "{{first_name}}" }, { label: "Full name", v: "{{name}}" }, { label: "Business name", v: "{{business}}" },
  { label: "Branch", v: "{{branch}}", lead: true }, { label: "Phone", v: "{{phone}}" }, { label: "Company", v: "{{company}}" }, { label: "Your name", v: "{{my_name}}", lead: true },
];

export function WaTemplateFields({ value, onChange, field, hint, presetScope, quick }: { value: WaTpl; onChange: (v: WaTpl) => void; field: string; hint?: string; presetScope?: WaPresetScope; quick?: "lead" | "broadcast" }) {
  const [list, setList] = useState<WaTemplate[] | null | undefined>(undefined);
  const [why, setWhy] = useState("");
  const [retrying, setRetrying] = useState(false);
  const fetchList = (fresh = false) => loadWa(fresh).then((l) => { setList(l.list); setWhy(l.error); setRetrying(false); });
  useEffect(() => { let on = true; loadWa().then((l) => { if (on) { setList(l.list); setWhy(l.error); } }); return () => { on = false; }; }, []);
  const approved = (list ?? []).filter((t) => t.status === "APPROVED");
  const cur = approved.find((t) => t.name === value.name && t.language === value.language);
  const missingSelection = !!value.name && !cur;
  const setParams = (n: number, params = value.params) => Array.from({ length: n }, (_, i) => params[i] ?? "");

  return (
    <div className="space-y-1.5">
      {approved.length > 0 ? (
        <SelectField aria-label="Approved template" className={field} value={cur ? `${cur.name}|${cur.language}` : missingSelection ? "__saved" : ""}
          onChange={(e) => {
            if (e.target.value === "__saved") return;
            const t = approved.find((x) => `${x.name}|${x.language}` === e.target.value);
            onChange(t ? { name: t.name, language: t.language, params: (presetScope ? presetAutomationValues(t, presetScope) : null) ?? setParams(t.vars) } : { name: "", language: "en", params: [] });
          }}>
          <option value="">Choose an approved template…</option>
          {missingSelection && <option value="__saved">{value.name} ({value.language})</option>}
          {approved.map((t) => <option key={t.id} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
        </SelectField>
      ) : null}
      {(approved.length === 0 || missingSelection) && (
        <div className="flex gap-1.5">
          <input value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value.trim() })} placeholder="template_name" aria-label="Template name" className={field} />
          <input value={value.language} onChange={(e) => onChange({ ...value, language: e.target.value.trim() })} aria-label="Language" className={field + " !w-16"} />
        </div>
      )}
      {cur && (
        <div className="text-xs text-muted-foreground whitespace-pre-wrap rounded-md bg-muted/50 p-2 space-y-1">
          {cur.headerFormat === "TEXT" ? <p className="font-medium text-foreground">{cur.headerText}</p>
            : cur.headerFormat !== "NONE" && <p className="font-medium text-foreground">{cur.headerFormat === "DOCUMENT" ? "PDF" : cur.headerFormat.toLowerCase()}: {cur.mediaSaved ? cur.mediaName : "no file saved"}</p>}
          <p>{cur.body}</p>
          {cur.footer && <p className="opacity-80">{cur.footer}</p>}
          {cur.buttons.length > 0 && <p className="text-indigo-500">{cur.buttons.map((b) => b.text).join("  ·  ")}</p>}
          {cur.headerFormat !== "NONE" && cur.headerFormat !== "TEXT" && !cur.mediaSaved && (
            <p className="text-amber-600 font-medium">Sending will fail until an admin uploads the file in Settings → WhatsApp.</p>
          )}
        </div>
      )}
      {(cur ? setParams(cur.vars) : value.params).map((pv, k) => {
        const put = (v: string) => onChange({ ...value, params: (cur ? setParams(cur.vars) : value.params).map((x, j) => (j === k ? v : x)) });
        return (
          <div key={k} className="space-y-1">
            <input value={pv} onChange={(e) => put(e.target.value)}
              placeholder={`Value for {{${k + 1}}} — e.g. {{first_name}}`} aria-label={`Template value ${k + 1}`} className={field} />
            {quick && (
              <div className="flex flex-wrap gap-1" role="group" aria-label={`Quick values for {{${k + 1}}}`}>
                {QUICK.filter((q) => quick === "lead" || !q.lead).map((q) => (
                  <button key={q.v} type="button" onClick={() => put(q.v)} aria-pressed={pv === q.v}
                    className={`rounded-full border px-2 py-0.5 text-[11px] ${pv === q.v ? "bg-indigo-600 text-white border-indigo-600" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}>{q.label}</button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {!cur && (approved.length === 0 || missingSelection) && (
        <button type="button" onClick={() => onChange({ ...value, params: [...value.params, ""] })} className="text-xs text-indigo-500 hover:underline">+ Add value</button>
      )}
      {value.params.some((p) => !p.trim()) && <p className="text-xs text-amber-700 dark:text-amber-400">Fill in every value before sending.</p>}
      {list && <button type="button" disabled={retrying} onClick={() => { setRetrying(true); void fetchList(true); }} className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-300">{retrying ? "Refreshing…" : "Refresh approved templates"}</button>}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {list === null && (
        <div className="text-xs rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 p-2 space-y-1">
          <p><b>Couldn&apos;t load your templates from WhatsApp:</b> {why || "unknown error"}</p>
          <p className="text-amber-800/80 dark:text-amber-200/80">{fixFor(why)} Until then, type the exact approved template name above.</p>
          <button type="button" disabled={retrying} onClick={() => { setRetrying(true); fetchList(true); }} className="font-medium underline underline-offset-2 disabled:opacity-60">{retrying ? "Trying…" : "Try again"}</button>
        </div>
      )}
      {list && approved.length === 0 && <p className="text-xs text-muted-foreground">No approved templates yet. Open Settings → WhatsApp → WhatsApp templates to submit one for review.</p>}
    </div>
  );
}

/** Plain-language next step for the usual reasons Meta refuses the template list. */
function fixFor(err: string): string {
  const e = err.toLowerCase();
  if (e.includes("fetch failed") || e.includes("timeout") || e.includes("reach")) return "The server couldn't reach Meta just now. Try again in a minute.";
  if (e.includes("business account id")) return "Add the WhatsApp Business Account ID (not the phone number ID) in Settings → WhatsApp.";
  if (e.includes("permission") || e.includes("(#200)") || e.includes("(#10)")) return "The access token needs the whatsapp_business_management permission, and the system user must be assigned to this WhatsApp account in Meta Business Settings.";
  if (e.includes("expired") || e.includes("session") || e.includes("oauth") || e.includes("token")) return "The access token is invalid or expired. Paste a permanent system-user token in Settings → WhatsApp.";
  if (e.includes("does not exist") || e.includes("unsupported get") || e.includes("(#100)")) return "The WhatsApp Business Account ID looks wrong. Copy it again from Meta Business Settings → Accounts → WhatsApp accounts.";
  return "Check the WhatsApp Business Account ID and access token in Settings → WhatsApp.";
}
