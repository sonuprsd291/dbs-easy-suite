"use client";

import { Dropdown } from "@/components/ui/dropdown";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Pencil, Trash2, X, Check } from "lucide-react";

type Field = { id: string; key: string; label: string; type: string; options: string[]; position: number };

const TYPES: { value: string; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "long_text", label: "Long text" },
  { value: "number", label: "Number" },
  { value: "url", label: "Link (URL)" },
  { value: "select", label: "Dropdown" },
  { value: "date", label: "Date" },
];
const typeLabel = (t: string) => TYPES.find((x) => x.value === t)?.label ?? t;

const input = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

export function CustomFieldsManager() {
  const [fields, setFields] = useState<Field[]>([]);
  const [form, setForm] = useState({ label: "", type: "text", options: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ label: "", options: "" });

  const load = useCallback(async () => {
    const r = await fetch("/api/custom-fields");
    if (r.ok) setFields(await r.json());
  }, []);
  useEffect(() => { load(); }, [load]);

  const parseOptions = (s: string) => s.split(/\n|,/).map((o) => o.trim()).filter(Boolean);

  async function call(url: string, method: string, body?: unknown) {
    setError(null);
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(d.error || "Something went wrong");
      return false;
    }
    await load();
    return true;
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await call("/api/custom-fields", "POST", {
      label: form.label,
      type: form.type,
      options: form.type === "select" ? parseOptions(form.options) : [],
    });
    if (ok) setForm({ label: "", type: "text", options: "" });
    setBusy(false);
  }

  async function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= fields.length) return;
    const a = fields[i], b = fields[j];
    await call(`/api/custom-fields/${a.id}`, "PATCH", { position: j });
    await call(`/api/custom-fields/${b.id}`, "PATCH", { position: i });
  }

  async function saveEdit(f: Field) {
    const ok = await call(`/api/custom-fields/${f.id}`, "PATCH", {
      label: draft.label,
      ...(f.type === "select" ? { options: parseOptions(draft.options) } : {}),
    });
    if (ok) setEditing(null);
  }

  async function remove(f: Field) {
    if (!window.confirm(`Delete the "${f.label}" field? Values already saved on leads are kept and come back if you re-create a field with the same name.`)) return;
    await call(`/api/custom-fields/${f.id}`, "DELETE");
  }

  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div>
        <h2 className="text-base font-semibold">Custom lead fields</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Add your own fields, such as &quot;Website or Instagram link&quot; or &quot;Biggest marketing problem&quot;. They show on every lead, can be
          edited by your team, and can be mapped in the WordPress plugin. Website forms with a field of the same name fill them automatically.
        </p>
      </div>

      {fields.length > 0 && (
        <div className="rounded-lg border divide-y">
          {fields.map((f, i) => (
            <div key={f.id} className="flex items-start gap-3 px-3 py-2.5 text-sm">
              <div className="flex flex-col">
                <button onClick={() => move(i, -1)} disabled={i === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30" aria-label="Move up"><ArrowUp className="w-3.5 h-3.5" /></button>
                <button onClick={() => move(i, 1)} disabled={i === fields.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30" aria-label="Move down"><ArrowDown className="w-3.5 h-3.5" /></button>
              </div>
              {editing === f.id ? (
                <div className="flex-1 min-w-0 space-y-2">
                  <input className={input} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} autoFocus />
                  {f.type === "select" && (
                    <textarea className={input} rows={3} value={draft.options} onChange={(e) => setDraft({ ...draft, options: e.target.value })} placeholder="One option per line" />
                  )}
                </div>
              ) : (
                <div className="flex-1 min-w-0">
                  <div className="font-medium">{f.label}</div>
                  <div className="text-xs text-muted-foreground">
                    {typeLabel(f.type)} · key <code>{f.key}</code>
                    {f.type === "select" && f.options.length > 0 && <> · {f.options.join(", ")}</>}
                  </div>
                </div>
              )}
              <div className="flex items-center gap-1 shrink-0">
                {editing === f.id ? (
                  <>
                    <button onClick={() => saveEdit(f)} className="p-1.5 rounded hover:bg-accent text-green-600" aria-label="Save"><Check className="w-4 h-4" /></button>
                    <button onClick={() => setEditing(null)} className="p-1.5 rounded hover:bg-accent" aria-label="Cancel"><X className="w-4 h-4" /></button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => { setEditing(f.id); setDraft({ label: f.label, options: f.options.join("\n") }); }}
                      className="p-1.5 rounded hover:bg-accent text-muted-foreground" aria-label={`Edit ${f.label}`}
                    ><Pencil className="w-3.5 h-3.5" /></button>
                    <button onClick={() => remove(f)} className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-red-600" aria-label={`Delete ${f.label}`}><Trash2 className="w-3.5 h-3.5" /></button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={add} className="space-y-3">
        <div className="text-sm font-medium">Add a field</div>
        <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
          <input className={input} placeholder="Field name, e.g. Website or Instagram link" required value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
          <Dropdown aria-label="Field type" value={form.type} onChange={(v) => setForm({ ...form, type: v })} options={TYPES.map((t) => ({ value: t.value, label: t.label }))} />
        </div>
        {form.type === "select" && (
          <textarea className={input} rows={3} placeholder={"Options, one per line\nSEO\nMeta Ads\nGoogle Ads"} value={form.options} onChange={(e) => setForm({ ...form, options: e.target.value })} />
        )}
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button disabled={busy} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">
          {busy ? "Adding…" : "Add field"}
        </button>
      </form>
    </div>
  );
}
