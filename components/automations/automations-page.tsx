"use client";

import { useCloseGuard } from "@/components/ui/close-guard";

import { WaTemplateFields } from "@/components/leads/wa-template-fields";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { usePhoneAction } from "@/components/mobile/phone-action";

import { AlertCircle, CheckCircle2, MinusCircle, Pencil, Plus, Trash2, X, Zap } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { Dropdown } from "@/components/ui/dropdown";
import { useTeam } from "@/components/auth/use-team";
import { COND_FIELDS, COND_OPS, describeConds, type Cond } from "@/lib/automation-fields";
import { SelectField } from "@/components/ui/select-field";

type Obj = Record<string, unknown>;
type Trigger = "new_lead" | "stage_changed" | "lead_idle" | "task_overdue" | "lead_replied" | "followup_due" | "lead_unassigned" | "no_response";
type Action = Obj & { type: string };
interface Automation { id: string; name: string; enabled: boolean; trigger: Trigger; config: Obj; actions: Action[]; runCount: number; lastRunAt: string | null }
interface Log {
  id: string; automationName: string; leadId: string | null; leadName: string | null; status: string; message: string | null; createdAt: string;
  retryTemplate: string | null; retryStatus: "running" | "sent" | "failed" | "uncertain" | null; retryMessage: string | null;
}
interface StageLite { id: string; name: string; color: string }
type Draft = { id?: string; name: string; trigger: Trigger; config: Obj; actions: Action[] };

const TRIGGER_LABEL: Record<Trigger, string> = {
  new_lead: "A new lead is created",
  stage_changed: "A lead moves to a stage",
  lead_idle: "A lead has had no activity for a while",
  task_overdue: "A task becomes overdue",
  lead_replied: "A lead sends a WhatsApp message",
  followup_due: "A lead's follow-up date arrives",
  lead_unassigned: "A new lead still has no owner after a while",
  no_response: "A new lead still hasn't been contacted after a while",
};
const MINUTE_TRIGGERS: Trigger[] = ["lead_unassigned", "no_response"];
const defaultConfig = (t: Trigger, keep: Cond[] = []): Obj =>
  t === "task_overdue" ? {} : { source: "", conditions: keep, ...(t === "lead_idle" ? { days: 5, stageIds: [] } : MINUTE_TRIGGERS.includes(t) ? { minutes: 10 } : {}) };
const SOURCES = [["", "Any source"], ["meta", "Meta Ads"], ["google", "Google Ads"], ["whatsapp", "WhatsApp"], ["form", "Website form"], ["manual", "Added manually"]];
const ACTION_LABEL: Record<string, string> = {
  assign: "Assign an owner", move_stage: "Move to a stage", create_task: "Create a task",
  send_email: "Send an email to the lead", send_whatsapp: "Send a WhatsApp message", notify: "Notify someone", add_note: "Add a note to the lead",
};
const VARS = "Use {{name}}, {{company}}, {{owner}}, {{stage}}, {{source}}, {{phone}}, {{email}}";

const blank = (type: string, stages: StageLite[]): Action => {
  switch (type) {
    case "assign": return { type, mode: "round_robin", userIds: [], onlyIfUnassigned: true };
    case "move_stage": return { type, stageId: stages[0]?.id ?? "" };
    case "create_task": return { type, title: "Call {{name}}", dueInDays: 1, assignee: "owner" };
    case "send_email": return { type, subject: "Thanks for getting in touch, {{name}}", body: "Hi {{name}},\n\nThanks for your enquiry. We'll be in touch shortly.\n\nRegards" };
    case "send_whatsapp": return { type, text: "Hi {{name}}, thanks for contacting us. How can we help?" };
    case "notify": return { type, to: "owner", title: "Automation", message: "{{name}} needs attention" };
    default: return { type: "add_note", text: "Handled by automation" };
  }
};

function templates(stages: StageLite[]): { title: string; desc: string; draft: Draft }[] {
  const won = stages.find((s) => /won/i.test(s.name))?.id ?? "";
  return [
    { title: "Share new leads fairly", desc: "Give each new lead to the next teammate in turn and tell them.",
      draft: { name: "Round-robin new leads", trigger: "new_lead", config: { source: "" }, actions: [{ type: "assign", mode: "round_robin", userIds: [], onlyIfUnassigned: true }] } },
    { title: "Call every new lead", desc: "Create a “Call” task due tomorrow for the lead's owner.",
      draft: { name: "Follow-up call task", trigger: "new_lead", config: { source: "" }, actions: [{ type: "create_task", title: "Call {{name}}", dueInDays: 1, assignee: "owner" }] } },
    { title: "WhatsApp welcome (template)", desc: "Message every new lead on WhatsApp with an approved template, including manually added ones",
      draft: { name: "WhatsApp welcome", trigger: "new_lead", config: { source: "" }, actions: [{ type: "send_whatsapp", templateName: "", language: "en", params: ["{{name}}"], text: "" }] } },
    { title: "Welcome email", desc: "Email every new lead that has an address, straight away.",
      draft: { name: "Welcome email", trigger: "new_lead", config: { source: "" }, actions: [blank("send_email", stages)] } },
    { title: "Wake up quiet leads", desc: "After 5 days with no activity, remind the owner with a task.",
      draft: { name: "Re-engage idle leads", trigger: "lead_idle", config: { days: 5, stageIds: [], source: "" }, actions: [{ type: "create_task", title: "Follow up with {{name}} (no activity for 5 days)", dueInDays: 0, assignee: "owner" }, { type: "notify", to: "owner", title: "Lead gone quiet", message: "{{name}} has had no activity for 5 days" }] } },
    { title: "Celebrate a win", desc: "When a lead reaches the Won stage, tell the whole team.",
      draft: { name: "Announce won deals", trigger: "stage_changed", config: { stageId: won, source: "" }, actions: [{ type: "notify", to: "all", title: "Deal won", message: "{{name}} ({{company}}) just became a customer" }] } },
    { title: "Escalate overdue tasks", desc: "When a task is overdue, notify the whole team.",
      draft: { name: "Overdue task alert", trigger: "task_overdue", config: {}, actions: [{ type: "notify", to: "all", title: "Task overdue", message: "{{task}} is overdue" }] } },
  ];
}

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

export function AutomationsPage() {
  const [list, setList] = useState<Automation[] | null>(null);
  const [logs, setLogs] = useState<Log[]>([]);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [retryError, setRetryError] = useState("");
  const [stages, setStages] = useState<StageLite[]>([]);
  usePhoneAction({ label: "New automation", icon: Plus, onClick: () => setDraft({ name: "", trigger: "new_lead", config: { source: "" }, actions: [blank("create_task", stages)] }) });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const team = useTeam();

  const load = useCallback(async () => {
    const [a, l] = await Promise.all([
      fetch("/api/automations", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/automations/logs", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ]);
    if (a) setList(a); else setError("Could not load automations");
    setLogs(l);
  }, []);
  useEffect(() => {
    load();
    fetch("/api/stages").then((r) => (r.ok ? r.json() : [])).then(setStages).catch(() => {});
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const stageName = (id: unknown) => stages.find((s) => s.id === id)?.name ?? "a stage";
  const userName = (id: unknown) => team.find((u) => u.id === id)?.name ?? "a teammate";

  function summary(a: Automation): string {
    const c = a.config as { stageId?: string; days?: number; source?: string; minutes?: number; conditions?: Cond[] };
    const only = c.conditions?.length ? ` (only when ${describeConds(c.conditions)})` : "";
    const src = c.source ? ` from ${SOURCES.find((s) => s[0] === c.source)?.[1]}` : "";
    const when =
      a.trigger === "new_lead" ? `a new lead arrives${src}` :
      a.trigger === "stage_changed" ? `a lead${src} moves to ${c.stageId ? stageName(c.stageId) : "any stage"}` :
      a.trigger === "lead_idle" ? `a lead${src} has no activity for ${c.days} day${c.days === 1 ? "" : "s"}` :
      a.trigger === "lead_replied" ? `a lead${src} sends a WhatsApp message` :
      a.trigger === "followup_due" ? `a lead${src}'s follow-up date arrives` :
      a.trigger === "lead_unassigned" ? `a new lead${src} still has no owner after ${c.minutes} min` :
      a.trigger === "no_response" ? `a new lead${src} isn't contacted within ${c.minutes} min` : "a task becomes overdue";
    const then = a.actions.map((x) => {
      switch (x.type) {
        case "assign": return x.mode === "user" ? `assign to ${userName(x.userId)}` : "assign round-robin";
        case "move_stage": return `move to ${stageName(x.stageId)}`;
        case "create_task": return "create a task";
        case "send_email": return "send an email";
        case "send_whatsapp": return "send a WhatsApp";
        case "notify": return "send a notification";
        default: return "add a note";
      }
    });
    return `When ${when}${only}, ${then.join(", then ")}.`;
  }

  async function toggle(a: Automation) {
    setList((l) => l && l.map((x) => (x.id === a.id ? { ...x, enabled: !x.enabled } : x)));
    const r = await fetch(`/api/automations/${a.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !a.enabled }) }).catch(() => null);
    if (!r || !r.ok) load();
  }
  async function remove(a: Automation) {
    if (!window.confirm(`Delete “${a.name}”? Its history is removed too.`)) return;
    await fetch(`/api/automations/${a.id}`, { method: "DELETE" }).catch(() => {});
    load();
  }

  async function retryWhatsApp(log: Log) {
    if (!log.retryTemplate || retrying) return;
    if (!window.confirm(`Retry the WhatsApp template “${log.retryTemplate}” for ${log.leadName || "this lead"}?`)) return;
    setRetrying(log.id);
    setRetryError("");
    try {
      const res = await fetch(`/api/automations/logs/${encodeURIComponent(log.id)}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template: log.retryTemplate }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setRetryError(data.error || "Could not retry this message. Check Recent activity for the result.");
      }
    } catch {
      setRetryError("Could not confirm the retry result. Check Recent activity or the WhatsApp chat.");
    } finally {
      await load();
      setRetrying(null);
    }
  }

  const tpls = useMemo(() => templates(stages), [stages]);

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-4 md:p-6 space-y-6">
          <header className="flex flex-wrap items-center gap-3">
            <div className="mr-auto">
              <h1 className="text-xl font-semibold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Automations</h1>
              <p className="text-sm text-muted-foreground">Let the CRM do the routine work: assign leads, create tasks, send messages and send reminders.</p>
            </div>
            <button onClick={() => setDraft({ name: "", trigger: "new_lead", config: { source: "" }, actions: [blank("create_task", stages)] })}
              className="max-md:hidden inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium">
              <Plus className="w-4 h-4" /> New automation
            </button>
          </header>

          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

          <section aria-label="Your automations" className="space-y-2">
            {list === null && !error && <div className="h-20 rounded-xl border bg-card animate-pulse" />}
            {list?.length === 0 && <p className="text-sm text-muted-foreground rounded-xl border border-dashed p-6 text-center">No automations yet. Start from one of the ideas below, or create your own.</p>}
            {list?.map((a) => (
              <div key={a.id} className={`rounded-xl border bg-card p-4 flex items-start gap-3 ${a.enabled ? "" : "opacity-70"}`}>
                <button role="switch" aria-checked={a.enabled} aria-label={`${a.enabled ? "Turn off" : "Turn on"} ${a.name}`} onClick={() => toggle(a)}
                  className={`mt-0.5 relative w-9 h-5 rounded-full shrink-0 transition-colors ${a.enabled ? "bg-indigo-600" : "bg-muted-foreground/30"}`}>
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${a.enabled ? "left-[18px]" : "left-0.5"}`} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{a.name}</div>
                  <p className="text-sm text-muted-foreground">{summary(a)}</p>
                  <p className="text-xs text-muted-foreground mt-1 tabular-nums">Ran {a.runCount} time{a.runCount === 1 ? "" : "s"} · last {ago(a.lastRunAt)}{a.enabled ? "" : " · paused"}</p>
                </div>
                <button onClick={() => setDraft({ id: a.id, name: a.name, trigger: a.trigger, config: a.config, actions: a.actions })} aria-label={`Edit ${a.name}`} className="p-2 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"><Pencil className="w-4 h-4" /></button>
                <button onClick={() => remove(a)} aria-label={`Delete ${a.name}`} className="p-2 rounded-md hover:bg-muted text-muted-foreground hover:text-red-500"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </section>

          <section aria-label="Ideas to start from">
            <h2 className="text-sm font-semibold mb-2">Ideas to start from</h2>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {tpls.map((t) => (
                <button key={t.title} onClick={() => setDraft(JSON.parse(JSON.stringify(t.draft)))} className="text-left rounded-xl border bg-card p-3 hover:border-indigo-400 transition-colors">
                  <div className="flex items-center gap-1.5 text-sm font-medium"><Zap className="w-3.5 h-3.5 text-indigo-500" />{t.title}</div>
                  <p className="text-xs text-muted-foreground mt-1">{t.desc}</p>
                </button>
              ))}
            </div>
          </section>

          <section aria-label="Recent activity">
            <h2 className="text-sm font-semibold mb-2">Recent activity</h2>
            {retryError && <p role="alert" className="mb-2 text-sm text-red-600">{retryError}</p>}
            {logs.length === 0 ? <p className="text-sm text-muted-foreground">Nothing has run yet. Activity appears here within a minute of an automation firing.</p> : (
              <ul className="rounded-xl border bg-card divide-y">
                {logs.map((g) => (
                  <li key={g.id} className="px-3 py-2.5 flex items-start gap-2 text-sm">
                    {g.status === "ok" || g.retryStatus === "sent" ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-green-600 shrink-0" /> : g.status === "failed" ? <AlertCircle className="w-4 h-4 mt-0.5 text-red-500 shrink-0" /> : <MinusCircle className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <div><span className="font-medium">{g.automationName}</span>{g.leadName && <> · {g.leadId ? <a href={`/crm/leads/${g.leadId}`} className="text-indigo-600 dark:text-indigo-400 hover:underline">{g.leadName}</a> : g.leadName}</>}</div>
                      <div className="text-xs text-muted-foreground break-words">{g.message || (g.status === "running" ? "Running…" : "")}</div>
                      {g.retryStatus === "running" && <p className="text-xs text-muted-foreground">Retry started. Check the chat if the result doesn’t appear.</p>}
                      {g.retryMessage && <p className={`text-xs break-words ${g.retryStatus === "sent" ? "text-green-700 dark:text-green-400" : "text-muted-foreground"}`}>{g.retryMessage}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="text-xs text-muted-foreground tabular-nums">{ago(g.createdAt)}</span>
                      {g.retryTemplate && (
                        <button type="button" onClick={() => void retryWhatsApp(g)} disabled={retrying !== null}
                          className="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50">
                          {retrying === g.id ? "Retrying…" : "Retry WhatsApp"}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
      {draft && <Editor draft={draft} stages={stages} team={team} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); load(); }} />}
    </div>
  );
}

// ── editor ───────────────────────────────────────────────────────────────────

function Editor({ draft, stages, team, onClose, onSaved }: { draft: Draft; stages: StageLite[]; team: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const g = useCloseGuard(onClose);
  const [d, setD] = useState<Draft>(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cfg = d.config as { source?: string; stageId?: string; days?: number; stageIds?: string[]; minutes?: number; conditions?: Cond[] };
  const conds = cfg.conditions ?? [];
  const [custom, setCustom] = useState<{ key: string; label: string }[]>([]);
  useEffect(() => { fetch("/api/custom-fields").then((r) => (r.ok ? r.json() : [])).then(setCustom).catch(() => {}); }, []);
  const setCond = (i: number, patch: Partial<Cond>) => setCfg({ conditions: conds.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const fieldKind = (k: string) => COND_FIELDS.find((f) => f.key === k)?.kind;
  const setCfg = (patch: Obj) => setD((x) => ({ ...x, config: { ...x.config, ...patch } }));
  const setAction = (i: number, patch: Obj) => setD((x) => ({ ...x, actions: x.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) }));

  const stageOpts = stages.map((s) => ({ value: s.id, label: s.name, color: s.color }));
  const userOpts = team.map((u) => ({ value: u.id, label: u.name }));
  const taskPlaceholderNeeded = d.trigger === "task_overdue";

  async function save() {
    setBusy(true); setError("");
    const body = { name: d.name, trigger: d.trigger, config: d.config, actions: d.actions };
    const r = await fetch(d.id ? `/api/automations/${d.id}` : "/api/automations", { method: d.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) { const j = r ? await r.json().catch(() => ({})) : {}; setError(j.error || "Could not save. Try again."); return; }
    onSaved();
  }

  const field = "w-full rounded-lg border bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40";
  const label = "block text-xs font-medium text-muted-foreground mb-1";

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={g.request}>
      <div {...g.track} role="dialog" aria-label={d.id ? "Edit automation" : "New automation"} onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border bg-popover text-popover-foreground shadow-2xl">
        <div className="flex items-center gap-2 px-4 py-3 border-b shrink-0">
          <h2 className="font-semibold mr-auto">{d.id ? "Edit automation" : "New automation"}</h2>
          <button data-no-dirty onClick={g.request} aria-label="Close" className="p-1 rounded hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        {g.bar && <div className="px-4 pt-3">{g.bar}</div>}

        <div className="overflow-y-auto p-4 space-y-5">
          <div>
            <label className={label} htmlFor="auto-name">Name</label>
            <input id="auto-name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} maxLength={80} placeholder="e.g. Call every new lead" className={field} />
          </div>

          <div className="rounded-xl border p-3 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">When this happens</div>
            <Dropdown aria-label="Trigger" value={d.trigger} onChange={(v) => setD({ ...d, trigger: v as Trigger, config: defaultConfig(v as Trigger, conds) })}
              options={(Object.keys(TRIGGER_LABEL) as Trigger[]).map((k) => ({ value: k, label: TRIGGER_LABEL[k] }))} />
            {d.trigger === "stage_changed" && (
              <div><label className={label}>Stage</label>
                <Dropdown aria-label="Stage" value={cfg.stageId ?? ""} onChange={(v) => setCfg({ stageId: v })} options={[{ value: "", label: "Any stage" }, ...stageOpts]} /></div>
            )}
            {d.trigger === "lead_idle" && (
              <div className="flex items-center gap-2 text-sm">
                <span>No activity for</span>
                <input type="number" min={1} max={365} value={cfg.days ?? 5} onChange={(e) => setCfg({ days: Number(e.target.value) })} aria-label="Days idle" className={`${field} !w-20`} />
                <span>days (only open leads)</span>
              </div>
            )}
            {d.trigger !== "task_overdue" && (
              <div><label className={label}>Lead source</label>
                <Dropdown aria-label="Lead source" value={cfg.source ?? ""} onChange={(v) => setCfg({ source: v })} options={SOURCES.map(([value, lbl]) => ({ value, label: lbl }))} /></div>
            )}
            {MINUTE_TRIGGERS.includes(d.trigger) && (
              <div className="flex items-center gap-2 text-sm">
                <span>After</span>
                <input type="number" min={1} max={43200} value={cfg.minutes ?? 10} onChange={(e) => setCfg({ minutes: Number(e.target.value) })} aria-label="Minutes" className={`${field} !w-24`} />
                <span>minutes</span>
              </div>
            )}
            {d.trigger === "lead_replied" && <p className="text-xs text-muted-foreground">Runs for every message the lead sends. Old imported chats never trigger it.</p>}
            {d.trigger !== "task_overdue" && (
              <div className="space-y-2">
                <label className={label}>Only when</label>
                {conds.some((c, i) => i > 0 && c.join === "or") && <p className="text-xs text-muted-foreground -mt-1">Runs if every row in any one group matches. Or starts a new group.</p>}
                {conds.map((c, i) => {
                  const kind = fieldKind(c.field);
                  const needs = COND_OPS.find((o) => o.key === c.op)?.needsValue !== false;
                  const or = c.join === "or";
                  return (
                    <Fragment key={i}>
                    {i > 0 && (
                      <div className={`flex items-center gap-2 ${or ? "py-1" : ""}`}>
                        {or && <span className="h-px flex-1 bg-border" />}
                        <div role="radiogroup" aria-label={`Join filter ${i + 1}`} className="inline-flex rounded-md border p-0.5 text-[11px] font-semibold">
                          {(["and", "or"] as const).map((j) => (
                            <button key={j} type="button" role="radio" aria-checked={(c.join ?? "and") === j} onClick={() => setCond(i, { join: j === "or" ? "or" : undefined })}
                              className={`px-2 py-0.5 rounded uppercase ${(c.join ?? "and") === j ? (j === "or" ? "bg-amber-500 text-white" : "bg-indigo-600 text-white") : "text-muted-foreground hover:text-foreground"}`}>{j}</button>
                          ))}
                        </div>
                        <span className="h-px flex-1 bg-border" />
                      </div>
                    )}
                    <div className="grid gap-2 sm:grid-cols-[1.2fr_1fr_1.4fr_auto] items-start">
                      <SelectField aria-label="Field" className={field} value={c.field} onChange={(e) => setCond(i, { field: e.target.value, value: "" })}>
                        {[...new Set(COND_FIELDS.map((f) => f.group))].map((g) => (
                          <optgroup key={g} label={g}>{COND_FIELDS.filter((f) => f.group === g).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup>
                        ))}
                        {custom.length > 0 && <optgroup label="Your custom fields">{custom.map((f) => <option key={f.key} value={`custom.${f.key}`}>{f.label}</option>)}</optgroup>}
                      </SelectField>
                      <SelectField aria-label="Condition" className={field} value={c.op} onChange={(e) => setCond(i, { op: e.target.value })}>
                        {COND_OPS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                      </SelectField>
                      {!needs ? <span /> : kind === "stage" && (c.op === "is" || c.op === "is_not") ? (
                        <SelectField aria-label="Stage" className={field} value={c.value} onChange={(e) => setCond(i, { value: e.target.value })}><option value="">Choose…</option>{stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
                      ) : kind === "owner" && (c.op === "is" || c.op === "is_not") ? (
                        <SelectField aria-label="Owner" className={field} value={c.value} onChange={(e) => setCond(i, { value: e.target.value })}><option value="">Choose…</option>{team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>
                      ) : kind === "source" && (c.op === "is" || c.op === "is_not") ? (
                        <SelectField aria-label="Source" className={field} value={c.value} onChange={(e) => setCond(i, { value: e.target.value })}><option value="">Choose…</option>{SOURCES.filter((x) => x[0]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectField>
                      ) : (
                        <input aria-label="Value" className={field} value={c.value} onChange={(e) => setCond(i, { value: e.target.value })} placeholder={c.op === "contains" || c.op === "is" ? "value, or several separated by commas" : "value"} inputMode={c.op === "gt" || c.op === "lt" ? "decimal" : undefined} />
                      )}
                      <button onClick={() => setCfg({ conditions: conds.filter((_, j) => j !== i).map((x, j) => (j === 0 ? { field: x.field, op: x.op, value: x.value } : x)) })} aria-label="Remove filter" className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-red-500"><X className="w-4 h-4" /></button>
                    </div>
                    </Fragment>
                  );
                })}
                {conds.length < 10 && <button type="button" onClick={() => setCfg({ conditions: [...conds, { field: "formName", op: "contains", value: "" }] })} className="text-xs text-indigo-500 hover:underline">+ Add a filter (any lead field)</button>}
              </div>
            )}
            <p className="text-xs text-muted-foreground">It only reacts to things that happen after you turn it on, never to old leads.</p>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Then do this</div>
            {d.actions.map((a, i) => (
              <div key={i} className="rounded-xl border p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground tabular-nums w-4">{i + 1}.</span>
                  <div className="flex-1"><Dropdown size="sm" aria-label={`Action ${i + 1}`} value={a.type} onChange={(v) => setD((x) => ({ ...x, actions: x.actions.map((y, j) => (j === i ? blank(v, stages) : y)) }))}
                    options={Object.entries(ACTION_LABEL).map(([value, lbl]) => ({ value, label: lbl }))} /></div>
                  <button onClick={() => setD((x) => ({ ...x, actions: x.actions.filter((_, j) => j !== i) }))} disabled={d.actions.length === 1} aria-label={`Remove action ${i + 1}`} className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-red-500 disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
                </div>

                {a.type === "assign" && (<>
                  <Dropdown aria-label="How to assign" value={String(a.mode)} onChange={(v) => setAction(i, { mode: v })} options={[{ value: "round_robin", label: "Take turns across the team" }, { value: "user", label: "A specific person" }]} />
                  {a.mode === "user" && <Dropdown aria-label="Assign to" placeholder="Choose a person…" value={String(a.userId ?? "")} onChange={(v) => setAction(i, { userId: v })} options={userOpts} />}
                  {a.mode !== "user" && <p className="text-xs text-muted-foreground">Rotates through all active teammates.</p>}
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" role="switch" className="switch" checked={a.onlyIfUnassigned !== false} onChange={(e) => setAction(i, { onlyIfUnassigned: e.target.checked })} /> Only if the lead has no owner yet</label>
                </>)}
                {a.type === "move_stage" && <Dropdown aria-label="Stage" value={String(a.stageId ?? "")} onChange={(v) => setAction(i, { stageId: v })} options={stageOpts} />}
                {a.type === "create_task" && (<>
                  <input value={String(a.title ?? "")} onChange={(e) => setAction(i, { title: e.target.value })} placeholder="Task title" aria-label="Task title" className={field} />
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span>Due in</span>
                    <input type="number" min={0} max={365} value={Number(a.dueInDays ?? 0)} onChange={(e) => setAction(i, { dueInDays: Number(e.target.value) })} aria-label="Due in days" className={`${field} !w-16`} />
                    <span>days, for</span>
                    <div className="w-44"><Dropdown size="sm" aria-label="Task owner" value={String(a.assignee ?? "owner")} onChange={(v) => setAction(i, { assignee: v })}
                      options={[{ value: "owner", label: "The lead's owner" }, { value: "anyone", label: "Anyone (unassigned)" }, ...userOpts]} menuWidth="content" /></div>
                  </div>
                </>)}
                {a.type === "send_email" && (<>
                  <input value={String(a.subject ?? "")} onChange={(e) => setAction(i, { subject: e.target.value })} placeholder="Subject" aria-label="Email subject" className={field} />
                  <textarea value={String(a.body ?? "")} onChange={(e) => setAction(i, { body: e.target.value })} rows={5} aria-label="Email message" className={field} />
                  <p className="text-xs text-muted-foreground">Sent from your SMTP account (Settings → Email & push). Skipped if the lead has no email. {VARS}.</p>
                </>)}
                {a.type === "send_whatsapp" && (<>
                  <Dropdown aria-label="WhatsApp message type" value={a.templateName !== undefined ? "template" : "text"}
                    onChange={(v) => setAction(i, v === "template" ? { templateName: "", language: "en", params: [""] } : { templateName: undefined, language: undefined, params: undefined, text: String(a.text || "Hi {{name}}, thanks for contacting us. How can we help?") })}
                    options={[{ value: "text", label: "Free text (within 24h of their last message)" }, { value: "template", label: "Approved template (works anytime)" }]} />
                  {a.templateName === undefined ? (<>
                    <textarea value={String(a.text ?? "")} onChange={(e) => setAction(i, { text: e.target.value })} rows={3} aria-label="WhatsApp message" className={field} />
                    <p className="text-xs text-muted-foreground">Free text only delivers if the person messaged you in the last 24 hours. Failures show in Recent activity. {VARS}.</p>
                  </>) : (<>
                    <WaTemplateFields field={field} presetScope="crm" value={{ name: String(a.templateName ?? ""), language: String(a.language ?? "en"), params: Array.isArray(a.params) ? (a.params as string[]) : [] }}
                      onChange={(v) => setAction(i, { templateName: v.name, language: v.language, params: v.params })}
                      hint={`Create templates in Settings → WhatsApp. Values can use {{name}}, {{company}}, {{owner}}, {{phone}}, or {{stage}}.`} />
                  </>)}
                </>)}
                {a.type === "notify" && (<>
                  <Dropdown aria-label="Notify" value={String(a.to ?? "owner")} onChange={(v) => setAction(i, { to: v })} options={[{ value: "owner", label: "The lead's owner" }, { value: "all", label: "Everyone on the team" }, ...userOpts]} />
                  <input value={String(a.title ?? "")} onChange={(e) => setAction(i, { title: e.target.value })} placeholder="Title" aria-label="Notification title" className={field} />
                  <input value={String(a.message ?? "")} onChange={(e) => setAction(i, { message: e.target.value })} placeholder="Message" aria-label="Notification message" className={field} />
                </>)}
                {a.type === "add_note" && <input value={String(a.text ?? "")} onChange={(e) => setAction(i, { text: e.target.value })} placeholder="Note text" aria-label="Note" className={field} />}
              </div>
            ))}
            {d.actions.length < 8 && (
              <button onClick={() => setD((x) => ({ ...x, actions: [...x.actions, blank("notify", stages)] }))} className="inline-flex items-center gap-1.5 text-sm text-indigo-600 dark:text-indigo-400 hover:underline"><Plus className="w-4 h-4" /> Add another action</button>
            )}
            {taskPlaceholderNeeded && <p className="text-xs text-muted-foreground">For overdue tasks you can use {"{{task}}"} in messages. Actions that need a lead (email, WhatsApp, assign, move) are skipped for tasks without one.</p>}
          </div>
        </div>

        <div className="flex items-center gap-2 px-4 py-3 border-t shrink-0">
          {error && <span role="alert" className="text-sm text-red-500 mr-auto">{error}</span>}
          <button onClick={onClose} className="ml-auto h-9 px-3 rounded-lg border text-sm hover:bg-muted">Cancel</button>
          <button onClick={save} disabled={busy} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">{busy ? "Saving…" : d.id ? "Save changes" : "Create automation"}</button>
        </div>
      </div>
    </div>
  );
}
