"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { ConditionRow, newCond } from "@/components/ui/condition-row";
import { useTeam } from "@/components/auth/use-team";
import { useCustomFields } from "@/components/custom-fields/custom-field-input";
import { fieldDefs, type Cond } from "@/lib/lead-fields";

type Rule = { id: string; name: string; conds: Cond[]; action: "user" | "share" | "none"; users: string[] };

const MODES = [
  { value: "off", label: "Manual", desc: "New leads stay unassigned until someone takes them." },
  { value: "round_robin", label: "Round robin", desc: "Each new lead goes to the next person in turn." },
  { value: "fixed", label: "One person", desc: "Every new lead goes to the same teammate." },
] as const;

const ACTIONS = [
  { value: "user", label: "Assign to one person" },
  { value: "share", label: "Share between people (round robin)" },
  { value: "none", label: "Leave unassigned" },
];

const rid = () => Math.random().toString(36).slice(2, 10);

export function LeadAssignment() {
  const team = useTeam();
  const defs = fieldDefs(useCustomFields());
  const [mode, setMode] = useState("off");
  const [pool, setPool] = useState<string[]>([]);
  const [fixed, setFixed] = useState("");
  const [creator, setCreator] = useState(true);
  const [rules, setRules] = useState<Rule[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((s: Record<string, string>) => {
        setMode(["round_robin", "fixed"].includes(s["assign.mode"]) ? s["assign.mode"] : "off");
        setPool((s["assign.pool"] ?? "").split(",").filter(Boolean));
        setFixed(s["assign.fixed"] ?? "");
        setCreator(s["assign.manualToCreator"] !== "0");
        let rs: Rule[] = [];
        try { rs = JSON.parse(s["assign.rules"] || "[]"); } catch {}
        // Older "exceptions by source" become ordinary rules the first time this page loads
        const legacy: Rule[] = (["meta", "google", "whatsapp", "form"] as const)
          .filter((k) => s[`assign.source.${k}`])
          .map((k) => ({ id: rid(), name: `${k[0].toUpperCase()}${k.slice(1)} leads`, conds: [{ field: "source", op: "is", value: k }], action: "user" as const, users: [s[`assign.source.${k}`]] }));
        setRules([...rs, ...legacy]);
      })
      .finally(() => setLoaded(true));
  }, []);

  async function save() {
    setSaving(true); setMsg(null);
    const body: Record<string, string> = {
      "assign.mode": mode,
      "assign.pool": pool.join(","),
      "assign.fixed": mode === "fixed" ? fixed : "",
      "assign.manualToCreator": creator ? "1" : "0",
      "assign.rules": rules.length ? JSON.stringify(rules) : "",
    };
    for (const k of ["meta", "google", "whatsapp", "form", "manual"]) body[`assign.source.${k}`] = ""; // now handled by rules
    try {
      const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setMsg(r.ok ? { ok: true, text: "✓ Saved" } : { ok: false, text: "Save failed" });
    } catch { setMsg({ ok: false, text: "Save failed" }); }
    setSaving(false);
    setTimeout(() => setMsg(null), 3000);
  }

  async function applyNow() {
    if (!confirm("Run your saved rules on every open lead that has no owner? Won and lost leads are skipped.")) return;
    setMsg(null);
    const r = await fetch("/api/leads/assign-unassigned", { method: "POST" });
    const d = r.ok ? await r.json() : null;
    setMsg(d ? { ok: true, text: `Checked ${d.checked} unassigned lead${d.checked === 1 ? "" : "s"}, assigned ${d.assigned}.` } : { ok: false, text: "Could not run" });
  }

  const upd = (id: string, patch: Partial<Rule>) => setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => setRules((rs) => { const a = [...rs]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; });
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  if (!loaded) return <div className="skeleton h-64 rounded-xl" />;

  const chips = (selected: string[], onToggle: (id: string) => void, single = false) => (
    <div className="flex flex-wrap gap-2">
      {team.map((t) => {
        const on = selected.includes(t.id);
        return (
          <button key={t.id} type="button" aria-pressed={on} onClick={() => onToggle(t.id)}
            className={`px-3 py-1 rounded-full text-sm border transition-colors ${on ? "bg-foreground text-background border-foreground" : "hover:bg-muted text-muted-foreground"}`}>
            {t.name}
          </button>
        );
      })}
      {single && <span className="sr-only">Choose one</span>}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-card p-6 space-y-6">
        <div>
          <h2 className="text-base font-semibold">Assignment rules</h2>
          <p className="text-sm text-muted-foreground mt-0.5">When a lead arrives, the rules below are checked from top to bottom. The first one that matches decides the owner. If none match, the default applies.</p>
        </div>

        {rules.length === 0 && <p className="text-sm text-muted-foreground rounded-lg border border-dashed p-4">No custom rules yet. Add one to route leads by source, campaign, city, a custom field, or anything else you collect.</p>}

        <div className="space-y-3">
          {rules.map((r, i) => (
            <div key={r.id} className="rounded-lg border p-4 space-y-3 fade-in-fast">
              <div className="flex items-center gap-2">
                <span className="text-xs tabular-nums text-muted-foreground w-5">{i + 1}.</span>
                <input value={r.name} onChange={(e) => upd(r.id, { name: e.target.value })} placeholder="Rule name (optional)" aria-label="Rule name"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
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
                <button onClick={() => upd(r.id, { conds: [...r.conds, newCond(defs)] })} className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 hover:underline">
                  <Plus className="w-3 h-3" /> Add condition
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Then</div>
                <div className="max-w-sm"><Dropdown size="sm" aria-label="Action" value={r.action} onChange={(v) => upd(r.id, { action: v as Rule["action"], users: v === "user" ? r.users.slice(0, 1) : r.users })} options={ACTIONS} menuWidth="content" /></div>
                {r.action === "user" && chips(r.users, (id) => upd(r.id, { users: r.users[0] === id ? [] : [id] }), true)}
                {r.action === "share" && (<>
                  {chips(r.users, (id) => upd(r.id, { users: toggle(r.users, id) }))}
                  <p className="text-xs text-muted-foreground">{r.users.length ? `Takes turns between ${r.users.length} people.` : "Nobody selected: everyone active takes turns."}</p>
                </>)}
              </div>
            </div>
          ))}
        </div>

        <button onClick={() => setRules((rs) => [...rs, { id: rid(), name: "", conds: [newCond(defs)], action: "user", users: [] }])}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm hover:bg-muted">
          <Plus className="w-3.5 h-3.5" /> Add rule
        </button>
      </div>

      <div className="rounded-xl border bg-card p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold">Default for everything else</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Used when no rule above matches.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Default rule">
          {MODES.map((m) => (
            <button key={m.value} type="button" role="radio" aria-checked={mode === m.value} onClick={() => setMode(m.value)}
              className={`text-left rounded-lg border p-3 transition-colors ${mode === m.value ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-950/30 ring-1 ring-indigo-600" : "hover:bg-muted/50"}`}>
              <div className="text-sm font-medium">{m.label}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{m.desc}</div>
            </button>
          ))}
        </div>
        {mode === "round_robin" && (
          <div className="space-y-2 fade-in-fast">
            <label className="text-sm font-medium">Who takes part</label>
            {chips(pool, (id) => setPool((p) => toggle(p, id)))}
            <p className="text-xs text-muted-foreground">{pool.length ? `${pool.length} selected. Deactivated users are skipped.` : "Nobody selected: everyone active takes turns."}</p>
          </div>
        )}
        {mode === "fixed" && (
          <div className="space-y-1.5 max-w-xs fade-in-fast">
            <label className="text-sm font-medium">Assign everything to</label>
            <Dropdown aria-label="Teammate" value={fixed} onChange={setFixed} placeholder="Choose a teammate" options={team.map((t) => ({ value: t.id, label: t.name }))} />
          </div>
        )}
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" role="switch" className="switch mt-0.5" checked={creator} onChange={(e) => setCreator(e.target.checked)} />
          <span>
            <span className="text-sm font-medium block">Leads added by hand belong to whoever adds them</span>
            <span className="text-xs text-muted-foreground">Turn off to run manual leads through the rules like everything else.</span>
          </span>
        </label>
      </div>

      <div className="save-bar flex flex-wrap items-center gap-3">
        <button onClick={save} disabled={saving || (mode === "fixed" && !fixed)} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">
          {saving ? "Saving…" : "Save"}
        </button>
        <button onClick={applyNow} className="px-4 py-2 rounded-lg border text-sm hover:bg-muted" title="Save first, then run the rules on leads that have no owner">Apply to unassigned leads</button>
        {msg && <span className={`text-sm ${msg.ok ? "text-green-600 dark:text-green-400" : "text-red-500"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
