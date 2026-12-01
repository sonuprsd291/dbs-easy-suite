"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { ConditionRow, newCond } from "@/components/ui/condition-row";
import { useCustomFields } from "@/components/custom-fields/custom-field-input";
import { fieldDefs, type Cond } from "@/lib/lead-fields";

type Rule = { id: string; name: string; conds: Cond[]; target: string; value: string };
const rid = () => Math.random().toString(36).slice(2, 10);
const input = "w-full h-8 px-2.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

/** Settings → General: "if the lead matches X, fill field Y with Z" (for example form name contains Wedding → Service = Wedding White Labelling). */
export function FieldRules() {
  const custom = useCustomFields();
  const defs = fieldDefs(custom);
  const [rules, setRules] = useState<Rule[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((s: Record<string, string>) => { try { const rs = JSON.parse(s["fieldrules.rules"] || "[]"); if (Array.isArray(rs)) setRules(rs); } catch { /* none saved */ } })
      .finally(() => setLoaded(true));
  }, []);

  const upd = (id: string, patch: Partial<Rule>) => setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => setRules((rs) => { const a = [...rs]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; });

  async function save() {
    setSaving(true); setMsg(null);
    const clean = rules.filter((r) => r.target && r.value.trim());
    try {
      const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "fieldrules.rules": clean.length ? JSON.stringify(clean) : "" }) });
      setMsg(r.ok ? { ok: true, text: clean.length < rules.length ? "✓ Saved (rules with no field or value were skipped)" : "✓ Saved" } : { ok: false, text: "Save failed" });
    } catch { setMsg({ ok: false, text: "Save failed" }); }
    setSaving(false);
    setTimeout(() => setMsg(null), 4000);
  }

  async function applyNow() {
    if (!confirm("Run your saved rules on every existing lead? Only empty fields are filled; nothing already filled in is changed.")) return;
    setMsg(null);
    const r = await fetch("/api/leads/apply-field-rules", { method: "POST" });
    const d = r.ok ? await r.json() : null;
    setMsg(d ? { ok: true, text: `Checked ${d.checked} lead${d.checked === 1 ? "" : "s"}, filled in ${d.changed}.` } : { ok: false, text: "Could not run" });
  }

  if (!loaded) return <div className="skeleton h-40 rounded-xl" />;

  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div>
        <h2 className="text-base font-semibold">Automatic field values</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Fill a custom field from other information on the lead. Example: if <em>Form name</em> contains “wedding”, set <em>Service they need</em> to “Wedding White Labelling”.
          Rules run top to bottom and the first match wins; a field that already has a value is never changed. They apply to new leads from every channel, before lead assignment, so assignment rules can use the result.
        </p>
      </div>

      {custom.length === 0 && <p className="text-sm text-muted-foreground">Create a custom field above first. Rules fill custom fields.</p>}

      <div className="space-y-3">
        {rules.length === 0 && custom.length > 0 && <p className="text-sm text-muted-foreground">No rules yet.</p>}
        {rules.map((r, i) => {
          const target = custom.find((f) => f.key === r.target);
          return (
            <div key={r.id} className="rounded-lg border p-4 space-y-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground w-5">{i + 1}</span>
                <input value={r.name} onChange={(e) => upd(r.id, { name: e.target.value })} placeholder="Rule name (optional)" aria-label="Rule name" className={`${input} flex-1 min-w-0`} />
                <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="p-1.5 rounded hover:bg-muted disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
                <button onClick={() => move(i, 1)} disabled={i === rules.length - 1} aria-label="Move down" className="p-1.5 rounded hover:bg-muted disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
                <button onClick={() => setRules((rs) => rs.filter((x) => x.id !== r.id))} aria-label="Delete rule" className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">If {r.conds.length > 1 ? "all of these are true" : "the lead matches"}</div>
                {r.conds.length === 0 && <p className="text-xs text-muted-foreground">No conditions: this rule matches every lead.</p>}
                {r.conds.map((c, ci) => (
                  <ConditionRow key={ci} defs={defs} cond={c}
                    onChange={(nc) => upd(r.id, { conds: r.conds.map((x, xi) => (xi === ci ? nc : x)) })}
                    onRemove={() => upd(r.id, { conds: r.conds.filter((_, xi) => xi !== ci) })} />
                ))}
                <button onClick={() => upd(r.id, { conds: [...r.conds, newCond(defs, "formName")] })} className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 hover:underline">
                  <Plus className="w-3 h-3" /> Add condition
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Then set</div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-full sm:w-56"><Dropdown size="sm" aria-label="Field to fill" value={r.target} placeholder="Choose a field…" menuWidth="content"
                    onChange={(v) => upd(r.id, { target: v, value: "" })} options={custom.map((f) => ({ value: f.key, label: f.label }))} /></div>
                  <span className="text-sm text-muted-foreground">to</span>
                  <div className="w-full sm:w-64 min-w-0">
                    {target?.type === "select" ? (
                      <Dropdown size="sm" aria-label="Value" value={r.value} onChange={(v) => upd(r.id, { value: v })} placeholder="Choose…" menuWidth="content" options={target.options.map((o) => ({ value: o, label: o }))} />
                    ) : (
                      <input aria-label="Value" className={input} value={r.value} onChange={(e) => upd(r.id, { value: e.target.value })} placeholder="Value" />
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="save-bar flex flex-wrap items-center gap-3">
        <button onClick={() => setRules((rs) => [...rs, { id: rid(), name: "", conds: [newCond(defs, "formName")], target: custom[0]?.key ?? "", value: "" }])} disabled={custom.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm hover:bg-muted disabled:opacity-50">
          <Plus className="w-3.5 h-3.5" /> Add rule
        </button>
        <button onClick={save} disabled={saving} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">{saving ? "Saving…" : "Save"}</button>
        <button onClick={applyNow} className="px-4 py-2 rounded-lg border text-sm hover:bg-muted" title="Save first, then fill in empty fields on leads you already have">Apply to existing leads</button>
        {msg && <span className={`text-sm ${msg.ok ? "text-green-600 dark:text-green-400" : "text-red-500"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
