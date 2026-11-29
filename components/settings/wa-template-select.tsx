"use client";

import { useEffect, useState } from "react";
import { SelectField } from "@/components/ui/select-field";

type Tpl = { name: string; language: string; status: string; body: string };
let cache: Promise<Tpl[]> | null = null;
const load = () => (cache ??= fetch("/api/whatsapp/templates", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then((j) => (Array.isArray(j) ? j : [])).catch(() => { cache = null; return []; }));

/** Pick one approved WhatsApp template (name + language). Empty = none. */
export function WaTemplateSelect({ name, language, onChange, label, hint, onVars }: { name: string; language: string; onChange: (name: string, language: string) => void; label: string; hint?: string; onVars?: (count: number) => void }) {
  const [list, setList] = useState<Tpl[] | null>(null);
  useEffect(() => { let on = true; void load().then((l) => { if (on) setList(l.filter((t) => t.status === "APPROVED")); }); return () => { on = false; }; }, []);
  const cur = list?.find((t) => t.name === name && t.language === language);
  // How many {{n}} the chosen template has, for screens that let you pick what goes in each
  const vars = cur ? Math.max(0, ...Array.from(cur.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g), (m) => Number(m[1]))) : 0;
  useEffect(() => { onVars?.(vars); }, [vars, onVars]);
  return (
    <div className="space-y-1">
      <SelectField aria-label={label} className="rounded-lg border bg-background px-2.5 py-1.5 text-sm w-full max-w-md" value={name ? `${name}|${language}` : ""}
        onChange={(e) => { const [n, l] = e.target.value.split("|"); onChange(n ?? "", l ?? "en"); }}>
        <option value="">{list === null ? "Loading templates…" : "None"}</option>
        {name && !cur && <option value={`${name}|${language}`}>{name} ({language})</option>}
        {(list ?? []).map((t) => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
      </SelectField>
      {cur && <p className="text-xs text-muted-foreground whitespace-pre-wrap rounded-lg bg-muted/50 px-2.5 py-1.5 max-w-md">{cur.body}</p>}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
