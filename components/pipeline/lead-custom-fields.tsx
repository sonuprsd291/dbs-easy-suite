"use client";

import { useEffect, useState } from "react";

type Field = { id: string; key: string; label: string; type: string; options: string[] };

let cache: Promise<Field[]> | null = null;
function loadFields(): Promise<Field[]> {
  if (!cache) cache = fetch("/api/custom-fields").then((r) => (r.ok ? r.json() : [])).catch(() => []);
  return cache;
}

function parse(json: unknown): Record<string, string> {
  if (typeof json !== "string" || !json) return {};
  try { return JSON.parse(json) ?? {}; } catch { return {}; }
}

const input = "w-full px-2.5 py-1.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

/** Shows and edits a lead's custom-field values. */
export function LeadCustomFields({
  lead,
  onSaved,
}: {
  lead: { id: string; custom?: string | null };
  onSaved: (updated: Record<string, unknown>) => void;
}) {
  const [fields, setFields] = useState<Field[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const values = parse(lead.custom);

  useEffect(() => { loadFields().then(setFields); }, []);
  useEffect(() => { setEditing(false); }, [lead.id]);

  if (fields.length === 0) return null;

  async function save() {
    setSaving(true);
    try {
      const custom = Object.fromEntries(fields.map((f) => [f.key, draft[f.key] ?? ""]));
      const r = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ custom }),
      });
      if (r.ok) {
        onSaved(await r.json());
        setEditing(false);
      }
    } finally {
      setSaving(false);
    }
  }

  const display = (f: Field, v: string) => {
    if (f.type === "url") {
      const href = /^https?:\/\//i.test(v) ? v : `https://${v}`;
      return <a href={href} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline break-all">{v}</a>;
    }
    if (f.type === "date") {
      const d = new Date(v);
      return isNaN(d.getTime()) ? v : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    }
    return <span className="whitespace-pre-wrap break-words">{v}</span>;
  };

  return (
    <div className="space-y-2 pt-2 border-t">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Details</span>
        {!editing ? (
          <button onClick={() => { setDraft(values); setEditing(true); }} className="text-xs text-indigo-600 hover:underline">Edit</button>
        ) : (
          <div className="flex gap-3">
            <button onClick={() => setEditing(false)} className="text-xs text-muted-foreground hover:underline">Cancel</button>
            <button onClick={save} disabled={saving} className="text-xs text-indigo-600 font-medium hover:underline disabled:opacity-60">{saving ? "Saving…" : "Save"}</button>
          </div>
        )}
      </div>

      {editing ? (
        <div className="space-y-2.5">
          {fields.map((f) => {
            const v = draft[f.key] ?? "";
            const set = (val: string) => setDraft((d) => ({ ...d, [f.key]: val }));
            return (
              <label key={f.key} className="block space-y-1">
                <span className="text-xs text-muted-foreground">{f.label}</span>
                {f.type === "long_text" ? (
                  <textarea className={input} rows={3} value={v} onChange={(e) => set(e.target.value)} />
                ) : f.type === "select" ? (
                  <select className={input} value={v} onChange={(e) => set(e.target.value)}>
                    <option value="">—</option>
                    {[...new Set([...f.options, ...(v && !f.options.includes(v) ? [v] : [])])].map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input
                    className={input}
                    type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "url" ? "url" : "text"}
                    value={v}
                    onChange={(e) => set(e.target.value)}
                  />
                )}
              </label>
            );
          })}
        </div>
      ) : (
        <dl className="grid grid-cols-[7.5rem_1fr] gap-x-2 gap-y-1.5 text-xs">
          {fields.map((f) => (
            <div key={f.key} className="contents">
              <dt className="text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0">{values[f.key] ? display(f, values[f.key]) : <span className="text-muted-foreground">—</span>}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
