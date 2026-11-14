"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, X, Zap } from "lucide-react";
import { useConfirm } from "@/components/invoices/shared";

type App = "invoice" | "core";
type Trigger = { id: string; label: string; days?: "before" | "after"; stage?: boolean };
type Action = Record<string, unknown> & { type: string };
type Rule = { id: string; name: string; enabled: boolean; trigger: string; config: { days?: number; stageId?: string }; actions: Action[]; runs: number; lastRunAt: string | null };
type Meta = { rules: Rule[]; triggers: Trigger[]; actions: { id: string; label: string }[]; stages: { id: string; name: string }[]; team: { id: string; name: string }[] };
type Log = { id: string; ruleName: string; status: string; detail: string | null; createdAt: string };
type Draft = { id?: string; name: string; trigger: string; config: { days?: number; stageId?: string }; actions: Action[]; enabled: boolean };

const input = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50";
const btnPrimary = `${btn} bg-indigo-600 text-white hover:bg-indigo-700`;
const btnGhost = `${btn} border hover:bg-muted`;

const PLACEHOLDERS: Record<App, string> = {
  invoice: "{{customer}} {{number}} {{total}} {{balance}} {{due_date}} {{link}} {{business}}",
  core: "{{lead}} {{stage}} {{customer}} {{number}} {{total}} {{link}} {{business}}",
};

/** Ready-made rules people can start from. */
const STARTERS: Record<App, (stages: Meta["stages"]) => Draft[]> = {
  invoice: () => [
    { name: "Payment reminder 3 days after due", trigger: "invoice_overdue", config: { days: 3 }, enabled: true, actions: [
      { type: "whatsapp_customer", text: "Hello {{customer}}, a gentle reminder that invoice {{number}} for {{balance}} was due on {{due_date}}. You can view and pay it here: {{link}}\n\nThank you,\n{{business}}" },
      { type: "notify_team", to: "creator", message: "{{customer}} hasn't paid {{number}} ({{balance}}) yet. A reminder went out." },
    ] },
    { name: "Reminder 2 days before due", trigger: "invoice_due_soon", config: { days: 2 }, enabled: true, actions: [
      { type: "email_customer", subject: "Invoice {{number}} is due on {{due_date}}", body: "Hello {{customer}},\n\nJust a reminder that invoice {{number}} for {{balance}} is due on {{due_date}}.\nView it online: {{link}}\n\nThank you,\n{{business}}", attachPdf: true },
    ] },
    { name: "Thank the customer for payment", trigger: "invoice_paid", config: {}, enabled: true, actions: [
      { type: "whatsapp_customer", text: "Thank you {{customer}}! We've received full payment for invoice {{number}}.\n\n{{business}}" },
    ] },
    { name: "Tell me when a quote is accepted", trigger: "quote_accepted", config: {}, enabled: true, actions: [
      { type: "notify_team", to: "creator", message: "{{customer}} accepted quote {{number}} ({{total}}). Turn it into an invoice." },
    ] },
  ],
  core: (stages) => {
    const won = stages.find((s) => /won/i.test(s.name))?.id ?? stages[stages.length - 1]?.id ?? "";
    return [
      { name: "Lead won → draft invoice", trigger: "lead_stage_changed", config: { stageId: won }, enabled: true, actions: [
        { type: "create_document", docType: "invoice", itemText: "Services as discussed", gstRate: 18 },
      ] },
      { name: "Quote accepted → move lead to Won", trigger: "quote_accepted", config: {}, enabled: true, actions: [
        { type: "move_lead", stageId: won },
      ] },
    ];
  },
};

const blankAction = (type: string): Action => {
  if (type === "whatsapp_customer") return { type, text: "" };
  if (type === "email_customer") return { type, subject: "", body: "", attachPdf: true };
  if (type === "notify_team") return { type, to: "creator", message: "" };
  if (type === "create_document") return { type, docType: "quote", itemText: "Services as discussed", gstRate: 18 };
  return { type, stageId: "" };
};

export function RulesPage({ app, embedded = false }: { app: App; embedded?: boolean }) {
  const { confirm, dialog } = useConfirm();
  const [m, setM] = useState<Meta | null>(null);
  const [logs, setLogs] = useState<Log[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [r, l] = await Promise.all([fetch(`/api/rules?app=${app}`, { cache: "no-store" }), fetch(`/api/rules/logs?app=${app}`, { cache: "no-store" })]);
    if (r.ok) setM(await r.json()); else setErr((await r.json().catch(() => ({}))).error ?? "Could not load");
    if (l.ok) setLogs(await l.json());
  }, [app]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    if (!draft) return;
    setBusy(true); setErr("");
    const r = await fetch(draft.id ? `/api/rules/${draft.id}` : `/api/rules?app=${app}`, { method: draft.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Could not save"); return; }
    setDraft(null); load();
  }
  async function toggle(rule: Rule) {
    await fetch(`/api/rules/${rule.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !rule.enabled }) });
    load();
  }
  async function remove(rule: Rule) {
    if (!(await confirm({ title: `Delete “${rule.name}”?`, body: "Its run history goes too. To pause it instead, switch it off.", action: "Delete", danger: true }))) return;
    await fetch(`/api/rules/${rule.id}`, { method: "DELETE" });
    load();
  }

  const trig = (id: string) => m?.triggers.find((t) => t.id === id);
  const describe = (r: Rule) => {
    const t = trig(r.trigger);
    let when = t?.label ?? r.trigger;
    if (t?.days) when += ` (${r.config.days ?? 0} day${r.config.days === 1 ? "" : "s"} ${t.days === "before" ? "before" : "after"} the due date)`;
    if (t?.stage) when += `: ${m?.stages.find((s) => s.id === r.config.stageId)?.name ?? "?"}`;
    return `${when} → ${r.actions.map((a) => m?.actions.find((x) => x.id === a.type)?.label ?? a.type).join(", ")}`;
  };

  const title = app === "invoice" ? "Invoicing automations" : "Cross-app automations";
  const intro = app === "invoice"
    ? "Reminders, thank-yous and alerts for quotes and invoices. CRM automations stay in the CRM."
    : "Rules that connect apps, like a won lead creating a draft invoice. Rules for a single app live inside that app.";

  return (
    <div className={embedded ? "space-y-6" : "page flex-1 overflow-y-auto"}>
      {dialog}
      <div className={embedded ? "space-y-6" : "max-w-4xl mx-auto w-full p-4 md:p-8 space-y-6"}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            {!embedded && <h1 className="text-2xl font-bold">{title}</h1>}
            <p className="text-sm text-muted-foreground">{intro}</p>
          </div>
          {!draft && <button className={btnPrimary} onClick={() => setDraft({ name: "", trigger: m?.triggers[0]?.id ?? "", config: {}, actions: [], enabled: true })}><Plus className="w-4 h-4" /> New automation</button>}
        </div>

        {err && !draft && <p role="alert" className="text-sm text-red-500">{err}</p>}

        {draft && m && <Editor app={app} m={m} draft={draft} setDraft={setDraft} save={save} busy={busy} err={err} cancel={() => { setDraft(null); setErr(""); }} />}

        {m && m.rules.length === 0 && !draft && (
          <section className="rounded-xl border bg-card p-5 space-y-3">
            <p className="text-sm font-medium">Start from a ready-made automation</p>
            <div className="grid sm:grid-cols-2 gap-2">
              {STARTERS[app](m.stages).map((s) => (
                <button key={s.name} onClick={() => setDraft(s)} className="text-left rounded-lg border p-3 hover:bg-muted">
                  <span className="block text-sm font-medium">{s.name}</span>
                  <span className="block text-xs text-muted-foreground">{trig(s.trigger)?.label}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {m && m.rules.length > 0 && (
          <ul className="space-y-2">
            {m.rules.map((r) => (
              <li key={r.id} className="rounded-xl border bg-card p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex gap-3 min-w-0 flex-1">
                  <Zap className={`w-4 h-4 mt-0.5 shrink-0 ${r.enabled ? "text-indigo-600" : "text-muted-foreground"}`} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{describe(r)}</p>
                    <p className="text-xs text-muted-foreground">{r.runs} run{r.runs === 1 ? "" : "s"}{r.lastRunAt ? ` · last ${new Date(r.lastRunAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-7 sm:pl-0 shrink-0">
                  <label className="flex items-center gap-2 text-sm mr-auto sm:mr-1"><input type="checkbox" checked={r.enabled} onChange={() => toggle(r)} /> {r.enabled ? "On" : "Off"}</label>
                  <button className={btnGhost} onClick={() => setDraft({ id: r.id, name: r.name, trigger: r.trigger, config: r.config, actions: r.actions, enabled: r.enabled })}>Edit</button>
                  <button className="p-2 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-muted" aria-label={`Delete ${r.name}`} onClick={() => remove(r)}><Trash2 className="w-4 h-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <section className="rounded-xl border bg-card p-4 md:p-5 space-y-2">
          <h2 className="font-semibold">Recent runs</h2>
          {logs.length === 0 ? <p className="text-sm text-muted-foreground">Nothing has run yet. Automations only react to things that happen after they&apos;re switched on.</p> : (
            <ul className="divide-y text-sm">
              {logs.map((l) => (
                <li key={l.id} className="py-2.5 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className={`shrink-0 text-xs font-medium rounded-full px-2 py-0.5 ${l.status === "ok" ? "bg-green-500/15 text-green-700 dark:text-green-300" : l.status === "failed" ? "bg-red-500/15 text-red-700 dark:text-red-300" : "bg-muted text-muted-foreground"}`}>{l.status === "ok" ? "Done" : l.status === "failed" ? "Failed" : l.status === "running" ? "Running" : "Skipped"}</span>
                    <span className="font-medium truncate mr-auto">{l.ruleName}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{new Date(l.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
                  </div>
                  {l.detail && <p className="text-muted-foreground text-xs break-words">{l.detail}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

// Outside Editor so typing doesn't remount the fields
const L = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block space-y-1"><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>;

function Editor({ app, m, draft, setDraft, save, busy, err, cancel }: {
  app: App; m: Meta; draft: Draft; setDraft: (d: Draft) => void; save: () => void; busy: boolean; err: string; cancel: () => void;
}) {
  const t = m.triggers.find((x) => x.id === draft.trigger);
  const setAction = (i: number, patch: Record<string, unknown>) => setDraft({ ...draft, actions: draft.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  return (
    <section className="rounded-xl border bg-card p-5 md:p-6 space-y-5">
      <div className="flex items-center"><h2 className="font-semibold mr-auto">{draft.id ? "Edit automation" : "New automation"}</h2><button aria-label="Close" className="p-1.5 rounded-lg hover:bg-muted" onClick={cancel}><X className="w-4 h-4" /></button></div>
      <L label="Name"><input className={input} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Payment reminder" /></L>

      <div className="space-y-2">
        <p className="text-sm font-medium">When</p>
        <div className="flex flex-wrap gap-2 items-center">
          <select className={input + " sm:w-auto"} value={draft.trigger} onChange={(e) => setDraft({ ...draft, trigger: e.target.value, config: {} })}>
            {m.triggers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          {t?.days && (
            <span className="flex items-center gap-2 text-sm">
              <input className={input + " w-20"} type="number" min={t.days === "after" ? 1 : 0} max={365} value={draft.config.days ?? (t.days === "after" ? 1 : 2)}
                onChange={(e) => setDraft({ ...draft, config: { ...draft.config, days: Number(e.target.value) } })} />
              days {t.days === "before" ? "before" : "after"} the due date
            </span>
          )}
          {t?.stage && (
            <select className={input + " sm:w-auto"} value={draft.config.stageId ?? ""} onChange={(e) => setDraft({ ...draft, config: { ...draft.config, stageId: e.target.value } })}>
              <option value="">Choose a stage</option>
              {m.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <p className="text-sm font-medium">Then</p>
        {draft.actions.map((a, i) => (
          <div key={i} className="rounded-lg border p-3 space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium mr-auto">{i + 1}. {m.actions.find((x) => x.id === a.type)?.label}</span>
              <button aria-label="Remove action" className="p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-muted" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })}><Trash2 className="w-4 h-4" /></button>
            </div>
            {a.type === "whatsapp_customer" && (
              <>
                <L label="Message (sent within 24 hours of their last message; otherwise use an approved template below)">
                  <textarea className={input + " resize-y"} rows={4} value={String(a.text ?? "")} onChange={(e) => setAction(i, { text: e.target.value })} />
                </L>
                <div className="grid sm:grid-cols-3 gap-2">
                  <L label="Approved template name (optional)"><input className={input} value={String(a.templateName ?? "")} placeholder="payment_reminder" onChange={(e) => setAction(i, { templateName: e.target.value })} /></L>
                  <L label="Language"><input className={input} value={String(a.language ?? "en")} onChange={(e) => setAction(i, { language: e.target.value })} /></L>
                  <L label="Template values, one per line"><textarea className={input + " resize-y"} rows={2} value={((a.params as string[]) ?? []).join("\n")} onChange={(e) => setAction(i, { params: e.target.value.split("\n") })} /></L>
                </div>
              </>
            )}
            {a.type === "email_customer" && (
              <>
                <L label="Subject"><input className={input} value={String(a.subject ?? "")} onChange={(e) => setAction(i, { subject: e.target.value })} /></L>
                <L label="Message"><textarea className={input + " resize-y"} rows={5} value={String(a.body ?? "")} onChange={(e) => setAction(i, { body: e.target.value })} /></L>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={a.attachPdf !== false} onChange={(e) => setAction(i, { attachPdf: e.target.checked })} /> Attach the PDF</label>
              </>
            )}
            {a.type === "notify_team" && (
              <div className="grid sm:grid-cols-3 gap-2">
                <L label="Who">
                  <select className={input} value={String(a.to ?? "creator")} onChange={(e) => setAction(i, { to: e.target.value })}>
                    <option value="creator">{app === "core" ? "The lead owner / document creator" : "Whoever made the document"}</option>
                    <option value="admins">All admins</option>
                    {m.team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </L>
                <div className="sm:col-span-2"><L label="Message"><input className={input} value={String(a.message ?? "")} onChange={(e) => setAction(i, { message: e.target.value })} /></L></div>
              </div>
            )}
            {a.type === "create_document" && (
              <div className="grid sm:grid-cols-3 gap-2">
                <L label="Create">
                  <select className={input} value={String(a.docType ?? "quote")} onChange={(e) => setAction(i, { docType: e.target.value })}>
                    <option value="quote">A draft quote</option><option value="invoice">A draft invoice</option>
                  </select>
                </L>
                <L label="Item description"><input className={input} value={String(a.itemText ?? "")} onChange={(e) => setAction(i, { itemText: e.target.value })} /></L>
                <L label="GST %">
                  <select className={input} value={String(a.gstRate ?? 18)} onChange={(e) => setAction(i, { gstRate: Number(e.target.value) })}>
                    {[0, 5, 12, 18, 28].map((g) => <option key={g} value={g}>{g}%</option>)}
                  </select>
                </L>
                <p className="sm:col-span-3 text-xs text-muted-foreground">Uses the lead&apos;s name, phone, email and deal value. It stays a draft so someone checks it before it goes out.</p>
              </div>
            )}
            {a.type === "move_lead" && (
              <L label="Move the lead to">
                <select className={input + " sm:w-auto"} value={String(a.stageId ?? "")} onChange={(e) => setAction(i, { stageId: e.target.value })}>
                  <option value="">Choose a stage</option>
                  {m.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </L>
            )}
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {m.actions.map((x) => (
            <button key={x.id} className={btnGhost} onClick={() => setDraft({ ...draft, actions: [...draft.actions, blankAction(x.id)] })}><Plus className="w-4 h-4" /> {x.label}</button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">You can use {PLACEHOLDERS[app]} in messages.</p>
      </div>

      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button className={btnPrimary} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save automation"}</button>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> Switched on</label>
        <button className={btnGhost} onClick={cancel}>Cancel</button>
      </div>
    </section>
  );
}
