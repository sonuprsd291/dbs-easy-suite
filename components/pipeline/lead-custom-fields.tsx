"use client";

import { useEffect, useState } from "react";
import { prettyValue } from "@/lib/pretty-value";
import { SlidersHorizontal } from "lucide-react";
import { CustomFieldInput, useCustomFields, type CustomFieldDef as Field } from "@/components/custom-fields/custom-field-input";

function parse(json: unknown): Record<string, string> {
  if (typeof json !== "string" || !json) return {};
  try { return JSON.parse(json) ?? {}; } catch { return {}; }
}

/** Shows and edits a lead's custom-field values. */
export function LeadCustomFields({
  lead,
  onSaved,
  card = false,
  layout,
}: {
  card?: boolean;
  /** "tab": every field shown, two columns, larger text (the lead page's Details tab) */
  layout?: "tab";
  lead: { id: string; custom?: string | null };
  onSaved: (updated: Record<string, unknown>) => void;
}) {
  const fields = useCustomFields();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [showEmpty, setShowEmpty] = useState(layout === "tab");
  const values = parse(lead.custom);

  useEffect(() => { setEditing(false); setShowEmpty(layout === "tab"); }, [lead.id, layout]);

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
    return <span className="whitespace-pre-wrap break-words">{prettyValue(v)}</span>;
  };

  if (layout === "tab") {
    const filledCount = fields.filter((f) => values[f.key]).length;
    const shown = showEmpty ? fields : fields.filter((f) => values[f.key]);
    const btn = "inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-medium";
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="mr-auto text-sm text-muted-foreground"><span className="font-semibold text-foreground tabular-nums">{filledCount}</span> of {fields.length} filled in</p>
          {editing ? (
            <>
              <button onClick={() => setEditing(false)} className={`${btn} border hover:bg-muted`}>Cancel</button>
              <button onClick={save} disabled={saving} className={`${btn} bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60`}>{saving ? "Saving…" : "Save"}</button>
            </>
          ) : (
            <>
              {filledCount < fields.length && filledCount > 0 && (
                <button onClick={() => setShowEmpty((o) => !o)} className="text-xs text-muted-foreground hover:text-foreground">{showEmpty ? "Hide empty" : "Show empty"}</button>
              )}
              <button onClick={() => { setDraft(values); setEditing(true); }} className={`${btn} border hover:bg-muted`}>{filledCount ? "Edit" : "Fill in details"}</button>
            </>
          )}
        </div>
        {editing ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((f) => (
              <label key={f.key} className={`block space-y-1.5 min-w-0 ${f.type === "long_text" ? "sm:col-span-2" : ""}`}>
                <span className="text-[13px] font-medium">{f.label}</span>
                <CustomFieldInput field={f} value={draft[f.key] ?? ""} onChange={(val) => setDraft((d) => ({ ...d, [f.key]: val }))}
                  className={f.type === "long_text" ? "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" : "w-full h-10 rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"} />
              </label>
            ))}
          </div>
        ) : (
          <dl className="grid gap-2 sm:grid-cols-2">
            {(shown.length ? shown : fields).map((f) => (
              <div key={f.key} role="button" tabIndex={0} onClick={(e) => { if ((e.target as HTMLElement).closest("a")) return; setDraft(values); setEditing(true); }}
                onKeyDown={(e) => { if (e.key === "Enter") { setDraft(values); setEditing(true); } }} title="Click to edit"
                className={`cursor-pointer rounded-xl border px-3 py-2.5 hover:border-indigo-300 hover:bg-muted/40 min-w-0 ${f.type === "long_text" ? "sm:col-span-2" : ""}`}>
                <dt className="text-xs text-muted-foreground">{f.label}</dt>
                <dd className="text-sm mt-0.5 min-w-0">{values[f.key] ? display(f, values[f.key]) : <span className="text-muted-foreground/70">Not filled</span>}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    );
  }

  return (
    <div className={card ? "rounded-2xl border bg-card p-4 space-y-3" : "space-y-2 pt-2 border-t"}>
      <div className="flex items-center justify-between">
        {card ? <h2 className="text-sm font-semibold inline-flex items-center gap-2"><SlidersHorizontal className="w-4 h-4 text-indigo-600" /> Details</h2> : <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Details</span>}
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
                <CustomFieldInput field={f} value={v} onChange={set} />
              </label>
            );
          })}
        </div>
      ) : (
        <>
          {/* Different forms ask different questions, so only show what this lead actually answered */}
          {(() => {
            const filled = fields.filter((f) => values[f.key]);
            const shown = showEmpty ? fields : filled;
            const hidden = fields.length - filled.length;
            return (
              <>
                {shown.length === 0 && <p className="text-xs text-muted-foreground">Nothing filled in yet.</p>}
                {shown.length > 0 && (
                  <dl className={card ? "grid grid-cols-[minmax(0,8rem)_1fr] gap-x-3 gap-y-2 text-sm" : "grid grid-cols-[7.5rem_1fr] gap-x-2 gap-y-1.5 text-xs"}>
                    {shown.map((f) => (
                      <div key={f.key} className="contents">
                        <dt className="text-muted-foreground">{f.label}</dt>
                        <dd className="min-w-0">{values[f.key] ? display(f, values[f.key]) : <span className="text-muted-foreground">—</span>}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {hidden > 0 && (
                  <button onClick={() => setShowEmpty((o) => !o)} className="text-xs text-muted-foreground hover:underline">
                    {showEmpty ? "Hide empty fields" : `Show ${hidden} empty field${hidden === 1 ? "" : "s"}`}
                  </button>
                )}
              </>
            );
          })()}
        </>
      )}
    </div>
  );
}
