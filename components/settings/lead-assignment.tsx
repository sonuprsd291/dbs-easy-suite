"use client";

import { useEffect, useState } from "react";
import { Dropdown } from "@/components/ui/dropdown";
import { useTeam } from "@/components/auth/use-team";

const SOURCES = [
  ["meta", "Meta Ads"],
  ["google", "Google Ads"],
  ["whatsapp", "WhatsApp"],
  ["form", "Website form"],
] as const;

const MODES = [
  { value: "off", label: "Manual", desc: "New leads stay unassigned until someone takes them." },
  { value: "round_robin", label: "Round robin", desc: "Each new lead goes to the next person in turn." },
  { value: "fixed", label: "One person", desc: "Every new lead goes to the same teammate." },
] as const;

export function LeadAssignment() {
  const team = useTeam();
  const [mode, setMode] = useState("off");
  const [pool, setPool] = useState<string[]>([]);
  const [fixed, setFixed] = useState("");
  const [creator, setCreator] = useState(true);
  const [bySource, setBySource] = useState<Record<string, string>>({});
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
        setBySource(Object.fromEntries(SOURCES.map(([k]) => [k, s[`assign.source.${k}`] ?? ""])));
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
    };
    for (const [k] of SOURCES) body[`assign.source.${k}`] = bySource[k] ?? "";
    try {
      const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setMsg(r.ok ? { ok: true, text: "✓ Saved" } : { ok: false, text: "Save failed" });
    } catch { setMsg({ ok: false, text: "Save failed" }); }
    setSaving(false);
    setTimeout(() => setMsg(null), 3000);
  }

  const people = [{ value: "", label: "— Use the rule above —" }, ...team.map((t) => ({ value: t.id, label: t.name }))];
  const toggle = (id: string) => setPool((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  if (!loaded) return <div className="skeleton h-64 rounded-xl" />;

  return (
    <div className="rounded-xl border bg-card p-6 space-y-6">
      <div>
        <h2 className="text-base font-semibold">Lead assignment</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Decide who owns a new lead the moment it arrives. Anyone can still re-assign a lead from its page.</p>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium">Rule for new leads</label>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Assignment rule">
          {MODES.map((m) => (
            <button key={m.value} type="button" role="radio" aria-checked={mode === m.value} onClick={() => setMode(m.value)}
              className={`text-left rounded-lg border p-3 transition-colors ${mode === m.value ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-950/30 ring-1 ring-indigo-600" : "hover:bg-muted/50"}`}>
              <div className="text-sm font-medium">{m.label}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{m.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {mode === "round_robin" && (
        <div className="space-y-2 fade-in-fast">
          <label className="text-sm font-medium">Who takes part</label>
          <div className="flex flex-wrap gap-2">
            {team.map((t) => {
              const on = pool.includes(t.id);
              return (
                <button key={t.id} type="button" aria-pressed={on} onClick={() => toggle(t.id)}
                  className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${on ? "bg-foreground text-background border-foreground" : "hover:bg-muted text-muted-foreground"}`}>
                  {t.name}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">{pool.length ? `${pool.length} selected. Deactivated users are skipped.` : "Nobody selected — everyone active takes turns."}</p>
        </div>
      )}

      {mode === "fixed" && (
        <div className="space-y-1.5 max-w-xs fade-in-fast">
          <label className="text-sm font-medium">Assign everything to</label>
          <Dropdown aria-label="Teammate" value={fixed} onChange={setFixed} placeholder="Choose a teammate"
            options={team.map((t) => ({ value: t.id, label: t.name }))} />
        </div>
      )}

      <div className="space-y-2">
        <label className="text-sm font-medium">Exceptions by source</label>
        <p className="text-xs text-muted-foreground -mt-1">For example, send all WhatsApp chats to your support person. These win over the rule above.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {SOURCES.map(([k, label]) => (
            <div key={k} className="flex items-center gap-3">
              <span className="w-24 shrink-0 text-sm text-muted-foreground">{label}</span>
              <div className="flex-1 min-w-0">
                <Dropdown size="sm" aria-label={`${label} owner`} value={bySource[k] ?? ""} onChange={(v) => setBySource((s) => ({ ...s, [k]: v }))} options={people} menuWidth="content" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={creator} onChange={(e) => setCreator(e.target.checked)} className="mt-1 h-4 w-4 accent-indigo-600" />
        <span>
          <span className="text-sm font-medium block">Leads added by hand belong to whoever adds them</span>
          <span className="text-xs text-muted-foreground">Turn off to run manual leads through the same rule as everything else.</span>
        </span>
      </label>

      <div className="flex items-center gap-3">
        <button onClick={save} disabled={saving || (mode === "fixed" && !fixed)} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">
          {saving ? "Saving…" : "Save"}
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-green-600 dark:text-green-400" : "text-red-500"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
