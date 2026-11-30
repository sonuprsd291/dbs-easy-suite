"use client";

import { WaTemplateFields } from "@/components/leads/wa-template-fields";
import { useCallback, useEffect, useState } from "react";
import { BellRing, CheckCircle2, FileText, Loader2, Mail, MessageCircle, Plus, RefreshCw, Trash2, Users, X, Zap } from "lucide-react";
import { useConfirm } from "@/components/invoices/shared";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { WA_TEMPLATE_PRESETS, presetValues } from "@/lib/wa-template-presets";
import type { WaTemplate } from "@/lib/wa-templates";
import { SelectField } from "@/components/ui/select-field";

type App = "invoice" | "core";
type Trigger = { id: string; label: string; days?: "before" | "after"; daysText?: string; stage?: boolean };
type Action = Record<string, unknown> & { type: string };
type Rule = { id: string; name: string; enabled: boolean; trigger: string; config: { days?: number; stageId?: string }; actions: Action[]; runs: number; lastRunAt: string | null };
type Meta = { rules: Rule[]; triggers: Trigger[]; actions: { id: string; label: string }[]; stages: { id: string; name: string }[]; team: { id: string; name: string }[]; channels?: { email: boolean; whatsapp: boolean } };
type Log = { id: string; ruleName: string; status: string; detail: string | null; createdAt: string };
type Draft = { id?: string; name: string; trigger: string; config: { days?: number; stageId?: string }; actions: Action[]; enabled: boolean };

const input = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50";
const btnPrimary = `${btn} bg-indigo-600 text-white hover:bg-indigo-700`;
const btnGhost = `${btn} border hover:bg-muted`;

const PLACEHOLDERS: Record<App, string> = {
  invoice: "{{customer}} {{number}} {{total}} {{balance}} {{due_date}} {{link}} {{business}}",
  core: "{{lead}} {{stage}} {{customer}} {{number}} {{total}} {{link}} {{business}} · stock events: {{item}}",
};

/** Ready-made rules people can start from. */
const STARTERS: Record<App, (stages: Meta["stages"]) => Draft[]> = {
  invoice: () => [], // Invoicing has the ready-made list (RECIPES) instead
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


/** One-click automations for Invoicing. Each can message the customer by email and/or WhatsApp. */
type Recipe = {
  name: string; group: "paid" | "quotes" | "team"; blurb: string; trigger: string; days?: number;
  email?: { subject: string; body: string; attachPdf?: boolean }; whatsapp?: string; team?: string;
  /** The ready-made WhatsApp template this reminder uses once Meta approves it */
  tpl?: string;
};
const SIGN = "\n\nThank you,\n{{business}}";
const RECIPES: Recipe[] = [
  { group: "paid", name: "Reminder 3 days before due", tpl: "invoice_due_reminder", blurb: "A friendly heads-up before the due date.", trigger: "invoice_due_soon", days: 3,
    email: { subject: "Invoice {{number}} is due on {{due_date}}", body: "Hello {{customer}},\n\nA quick reminder that invoice {{number}} for {{balance}} is due on {{due_date}}. The PDF is attached, and you can view or pay it here: {{link}}" + SIGN, attachPdf: true },
    whatsapp: "Hello {{customer}}, a quick reminder that invoice {{number}} for {{balance}} is due on {{due_date}}. View it here: {{link}}" + SIGN },
  { group: "paid", name: "Due today reminder", tpl: "invoice_due_reminder", blurb: "On the due date itself.", trigger: "invoice_due_soon", days: 0,
    email: { subject: "Invoice {{number}} is due today", body: "Hello {{customer}},\n\nInvoice {{number}} for {{balance}} is due today. You can view or pay it here: {{link}}\n\nIf you've already paid, please ignore this message." + SIGN, attachPdf: true },
    whatsapp: "Hello {{customer}}, invoice {{number}} for {{balance}} is due today. View it here: {{link}}\nIf you've already paid, please ignore this." + SIGN },
  { group: "paid", name: "Overdue: 1 day after due", tpl: "invoice_due_reminder", blurb: "A polite nudge the day after it was due.", trigger: "invoice_overdue", days: 1,
    email: { subject: "Payment pending: invoice {{number}}", body: "Hello {{customer}},\n\nOur records show that invoice {{number}} for {{balance}} was due on {{due_date}} and is still pending. You can view and pay it here: {{link}}\n\nIf the payment is already on its way, thank you, and please ignore this." + SIGN, attachPdf: true },
    whatsapp: "Hello {{customer}}, invoice {{number}} for {{balance}} was due on {{due_date}} and is still pending. View it here: {{link}}" + SIGN },
  { group: "paid", name: "Overdue: 7 days after due", tpl: "invoice_overdue_reminder", blurb: "A firmer follow-up a week later.", trigger: "invoice_overdue", days: 7,
    email: { subject: "Second reminder: invoice {{number}} is overdue", body: "Hello {{customer}},\n\nInvoice {{number}} for {{balance}} is now a week past its due date ({{due_date}}). Please arrange the payment at the earliest: {{link}}\n\nIf there's an issue with the invoice, just reply and let us know." + SIGN, attachPdf: true },
    whatsapp: "Hello {{customer}}, invoice {{number}} for {{balance}} is now a week overdue (due {{due_date}}). Please arrange the payment: {{link}}\nReply here if there's any issue." + SIGN },
  { group: "paid", name: "Overdue: 15 days after due", tpl: "invoice_overdue_reminder", blurb: "Final reminder, and the team is told to call.", trigger: "invoice_overdue", days: 15,
    email: { subject: "Final reminder: invoice {{number}}", body: "Hello {{customer}},\n\nInvoice {{number}} for {{balance}} has been overdue since {{due_date}}. Please clear it this week: {{link}}\n\nWe'd be glad to help if you need a call to sort it out." + SIGN, attachPdf: true },
    whatsapp: "Hello {{customer}}, invoice {{number}} for {{balance}} has been overdue since {{due_date}}. Please clear it this week: {{link}}" + SIGN,
    team: "{{customer}} is 15 days late on {{number}} ({{balance}}). Give them a call." },
  { group: "paid", name: "Payment receipt", tpl: "payment_received_receipt", blurb: "Confirms every payment you record, with the balance left.", trigger: "payment_received",
    email: { subject: "Payment received for invoice {{number}}", body: "Hello {{customer}},\n\nThank you, we've received your payment towards invoice {{number}}. Balance remaining: {{balance}}.\nView the invoice: {{link}}" + SIGN, attachPdf: false },
    whatsapp: "Thank you {{customer}}! We've received your payment towards invoice {{number}}. Balance remaining: {{balance}}." + SIGN },
  { group: "paid", name: "Thank-you when fully paid", tpl: "invoice_paid_confirmation", blurb: "A thank-you once the invoice is cleared.", trigger: "invoice_paid",
    email: { subject: "Thank you: invoice {{number}} is fully paid", body: "Hello {{customer}},\n\nThank you! Invoice {{number}} for {{total}} is now fully paid. It was a pleasure working with you." + SIGN, attachPdf: true },
    whatsapp: "Thank you {{customer}}! Invoice {{number}} for {{total}} is now fully paid." + SIGN },
  { group: "quotes", name: "Quote follow-up after 3 days", tpl: "quote_follow_up", blurb: "If they haven't accepted or declined yet.", trigger: "quote_no_reply", days: 3,
    email: { subject: "Following up on quote {{number}}", body: "Hello {{customer}},\n\nJust following up on the quote {{number}} for {{total}} we sent you. You can view it and accept it online here: {{link}}\n\nHappy to answer any questions." + SIGN, attachPdf: true },
    whatsapp: "Hello {{customer}}, just following up on quote {{number}} for {{total}}. You can view and accept it here: {{link}}\nHappy to answer any questions." + SIGN,
    team: "{{customer}} hasn't replied to quote {{number}} ({{total}}) in 3 days. A follow-up went out." },
  { group: "quotes", name: "Quote expiring in 2 days", tpl: "quote_expiry_reminder", blurb: "A last chance before the quote's valid-till date.", trigger: "quote_expiring", days: 2,
    email: { subject: "Quote {{number}} is valid till {{due_date}}", body: "Hello {{customer}},\n\nA reminder that our quote {{number}} for {{total}} is valid till {{due_date}}. To go ahead, accept it here: {{link}}" + SIGN, attachPdf: false },
    whatsapp: "Hello {{customer}}, our quote {{number}} for {{total}} is valid till {{due_date}}. To go ahead, accept it here: {{link}}" + SIGN },
  { group: "team", name: "Alert: quote accepted", blurb: "Tells whoever made the quote, so they can invoice.", trigger: "quote_accepted",
    team: "{{customer}} accepted quote {{number}} ({{total}}). Turn it into an invoice." },
  { group: "team", name: "Alert: quote declined", blurb: "So someone can call and ask why.", trigger: "quote_declined",
    team: "{{customer}} declined quote {{number}} ({{total}})." },
  { group: "team", name: "Alert: invoice paid", blurb: "Good news to whoever made the invoice.", trigger: "invoice_paid",
    team: "{{customer}} paid {{number}} in full ({{total}})." },
];
const GROUPS: { id: Recipe["group"]; label: string; icon: React.ElementType }[] = [
  { id: "paid", label: "Get paid on time", icon: BellRing },
  { id: "quotes", label: "Win more quotes", icon: FileText },
  { id: "team", label: "Keep the team informed", icon: Users },
];
/** The WhatsApp action for a recipe: its approved template when there is one (delivers any time), else free text (24-hour window only) */
function waAction(r: Recipe, approved?: Set<string>): Action {
  const vals = r.tpl && approved?.has(r.tpl) ? presetValues(r.tpl) : null;
  return vals ? { type: "whatsapp_customer", templateName: r.tpl, language: "en", params: vals, text: r.whatsapp ?? "" } : { type: "whatsapp_customer", text: r.whatsapp ?? "" };
}
function recipeDraft(r: Recipe, ch: { email: boolean; whatsapp: boolean }, approved?: Set<string>): Draft {
  const actions: Action[] = [];
  if (r.email && ch.email) actions.push({ type: "email_customer", subject: r.email.subject, body: r.email.body, attachPdf: r.email.attachPdf !== false });
  if (r.whatsapp && ch.whatsapp) actions.push(waAction(r, approved));
  if (r.team) actions.push({ type: "notify_team", to: "creator", message: r.team });
  return { name: r.name, trigger: r.trigger, config: r.days !== undefined ? { days: r.days } : {}, actions, enabled: true };
}

const blankAction = (type: string): Action => {
  if (type === "whatsapp_customer") return { type, text: "" };
  if (type === "email_customer") return { type, subject: "", body: "", attachPdf: true };
  if (type === "notify_team") return { type, to: "creator", message: "" };
  if (type === "create_document") return { type, docType: "quote", itemText: "Services as discussed", gstRate: 18 };
  if (type === "draft_po") return { type };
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
    if (t?.days) when += ` (${r.config.days ?? 0} day${r.config.days === 1 ? "" : "s"} ${t.daysText ? t.daysText.replace(/^days /, "") : t.days === "before" ? "before the due date" : "after the due date"})`;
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

        {m && app === "invoice" && !draft && <Recipes m={m} onCustomise={setDraft} onChanged={load} toggle={toggle} />}

        {m && app === "core" && m.rules.length === 0 && !draft && (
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
          <>
          {app === "invoice" && <h2 className="font-semibold pt-2">Your automations</h2>}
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
                  <label className="flex items-center gap-2 text-sm mr-auto sm:mr-1"><input type="checkbox" role="switch" className="switch" checked={r.enabled} onChange={() => toggle(r)} /> {r.enabled ? "On" : "Off"}</label>
                  <button className={btnGhost} onClick={() => setDraft({ id: r.id, name: r.name, trigger: r.trigger, config: r.config, actions: r.actions, enabled: r.enabled })}>Edit</button>
                  <button className="p-2 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-muted" aria-label={`Delete ${r.name}`} onClick={() => remove(r)}><Trash2 className="w-4 h-4" /></button>
                </div>
              </li>
            ))}
          </ul>
          </>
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


function Recipes({ m, onCustomise, onChanged, toggle }: { m: Meta; onCustomise: (d: Draft) => void; onChanged: () => void; toggle: (r: Rule) => void }) {
  const ch = m.channels ?? { email: true, whatsapp: true };
  const [pick, setPick] = useState<Record<string, { email: boolean; whatsapp: boolean }>>({});
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const { isAdmin } = useCurrentUser();
  // WhatsApp templates in the account: which of the ready-made ones exist, and in what state
  const [tpls, setTpls] = useState<WaTemplate[] | null>(null);
  const [tplErr, setTplErr] = useState("");
  const [tplBusy, setTplBusy] = useState(false);
  const [tplNote, setTplNote] = useState("");
  const loadTpls = useCallback(async () => {
    if (!ch.whatsapp) return;
    const r = await fetch("/api/whatsapp/templates", { cache: "no-store" }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (r?.ok && Array.isArray(d)) { setTpls(d); setTplErr(""); } else setTplErr(d?.error ?? "Couldn't load your WhatsApp templates");
  }, [ch.whatsapp]);
  useEffect(() => { void loadTpls(); }, [loadTpls]);
  const status = (name: string) => tpls?.find((t) => t.name === name && t.language === "en")?.status ?? null;
  const approved = new Set(WA_TEMPLATE_PRESETS.filter((p) => status(p.name) === "APPROVED").map((p) => p.name));
  const needed = [...new Set(RECIPES.map((r) => r.tpl).filter((x): x is string => !!x))];
  const missing = needed.filter((n) => !status(n) || status(n) === "REJECTED");
  const allOk = needed.every((n) => status(n) === "APPROVED");
  const [showTpls, setShowTpls] = useState(false);
  // Switched-on reminders still sending free text although their template is now approved
  const upgradable = m.rules.flatMap((rule) => {
    const r = RECIPES.find((x) => x.name === rule.name);
    return r?.tpl && approved.has(r.tpl) && rule.actions.some((a) => a.type === "whatsapp_customer" && !a.templateName) ? [{ rule, r }] : [];
  });
  async function setUpAll() {
    setTplBusy(true); setTplNote(""); setTplErr("");
    const res = await fetch("/api/whatsapp/templates/presets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names: missing }) }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    setTplBusy(false);
    if (!res?.ok) { setTplErr(d?.error ?? "Couldn't reach Meta"); return; }
    const failed = (d.results as { name: string; status: string; error?: string }[]).filter((x) => x.status === "FAILED");
    setTplNote(failed.length ? `Sent the rest to Meta. ${failed.map((f) => `${f.name}: ${f.error}`).join(" · ")}` : "Sent to Meta for review. Approval usually takes a few minutes to a day: check back here.");
    void loadTpls();
  }
  async function useTemplates() {
    setTplBusy(true);
    for (const { rule, r } of upgradable) {
      const actions = rule.actions.map((a) => (a.type === "whatsapp_customer" && !a.templateName ? waAction(r, approved) : a));
      await fetch(`/api/rules/${rule.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: rule.name, trigger: rule.trigger, config: rule.config, actions, enabled: rule.enabled }) });
    }
    setTplBusy(false); setTplNote(`${upgradable.length} reminder${upgradable.length > 1 ? "s" : ""} now use${upgradable.length > 1 ? "" : "s"} the approved template.`);
    onChanged();
  }
  const chosen = (r: Recipe) => pick[r.name] ?? { email: ch.email || !ch.whatsapp, whatsapp: ch.whatsapp };
  async function turnOn(r: Recipe) {
    const d = recipeDraft(r, chosen(r), approved);
    if (!d.actions.length) { setErr(`Pick email or WhatsApp for “${r.name}”`); return; }
    setBusy(r.name); setErr("");
    const res = await fetch("/api/rules?app=invoice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
    setBusy("");
    if (!res.ok) { setErr((await res.json().catch(() => ({}))).error ?? "Couldn't switch it on"); return; }
    onChanged();
  }
  const chip = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs cursor-pointer select-none has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50 has-[:checked]:text-indigo-700 dark:has-[:checked]:bg-indigo-950/40 dark:has-[:checked]:text-indigo-300";
  return (
    <section className="space-y-4">
      <div>
        <h2 className="font-semibold">Ready-made automations</h2>
        <p className="text-sm text-muted-foreground">Pick how to reach the customer, then switch it on. Each one runs by itself every day and only for invoices from then on. Edit the wording any time.</p>
      </div>
      {(!ch.email || !ch.whatsapp) && (
        <p className="text-xs rounded-lg border border-amber-300/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 px-3 py-2">
          {!ch.email && "Email isn't connected yet (Core settings → Email & push). "}{!ch.whatsapp && "WhatsApp isn't connected yet (Core settings → WhatsApp). "}Messages on a channel that isn&apos;t connected are skipped.
        </p>
      )}
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {ch.whatsapp && (
        <div className="rounded-xl border bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-start gap-2">
            <MessageCircle className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
            <div className="mr-auto min-w-0">
              <h3 className="text-sm font-semibold">WhatsApp templates for these reminders</h3>
              <p className="text-xs text-muted-foreground">WhatsApp delivers a reminder any time only if it uses a template Meta has approved; without one it reaches only customers who messaged you in the last 24 hours. These are ready-made and written to pass review.</p>
            </div>
            <button aria-label="Check review status" title="Check review status" className={btnGhost + " !px-2.5"} onClick={() => void loadTpls()}><RefreshCw className="w-3.5 h-3.5" /></button>
            {isAdmin && missing.length > 0 && tpls && <button className={btnPrimary} disabled={tplBusy} onClick={setUpAll}>{tplBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Set up {missing.length === needed.length ? "all" : missing.length} with Meta</button>}
          </div>
          {tplErr ? <p className="text-xs text-red-500">{tplErr}</p> : !tpls ? <div className="skeleton h-16 rounded-lg" /> : allOk && !showTpls ? (
            <p className="flex items-center gap-1.5 text-sm text-green-700 dark:text-green-400"><CheckCircle2 className="w-4 h-4" /> All {needed.length} templates are approved: reminders reach customers any time. <button className="text-xs text-indigo-600 hover:underline" onClick={() => setShowTpls(true)}>Show</button></p>
          ) : (
            <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {needed.map((n) => {
                const p = WA_TEMPLATE_PRESETS.find((x) => x.name === n)!;
                const st = status(n);
                const look = st === "APPROVED" ? ["Approved", "bg-green-500/15 text-green-700 dark:text-green-400"] : st === "REJECTED" ? ["Rejected", "bg-red-500/15 text-red-600"] : st ? ["In review", "bg-amber-500/15 text-amber-700 dark:text-amber-300"] : ["Not set up", "bg-muted text-muted-foreground"];
                return (
                  <li key={n} className="rounded-lg border p-2.5">
                    <div className="flex items-center gap-2"><span className="text-sm font-medium mr-auto">{p.title}</span><span className={`text-[11px] font-medium rounded-full px-2 py-0.5 ${look[1]}`}>{look[0]}</span></div>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-3" title={p.body}>{p.body.replace(/\{\{(\d+)\}\}/g, (_x, k: string) => p.variables[Number(k) - 1]?.example ?? "")}</p>
                    <p className="text-[11px] text-muted-foreground/80 mt-1">Used by: {RECIPES.filter((r) => r.tpl === n).map((r) => r.name).join(", ")}</p>
                  </li>
                );
              })}
            </ul>
          )}
          {isAdmin && upgradable.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-green-500/10 px-3 py-2 text-sm">
              <span className="mr-auto">{upgradable.length} switched-on reminder{upgradable.length > 1 ? "s are" : " is"} still sending plain WhatsApp text. Switch {upgradable.length > 1 ? "them" : "it"} to the approved template?</span>
              <button className={btnPrimary + " !py-1.5 text-xs"} disabled={tplBusy} onClick={useTemplates}>Use approved templates</button>
            </div>
          )}
          {tplNote && <p role="status" className="text-xs text-green-700 dark:text-green-400">{tplNote}</p>}
          {!isAdmin && missing.length > 0 && tpls && <p className="text-xs text-muted-foreground">An admin can set these up here with one click.</p>}
        </div>
      )}
      {GROUPS.map((g) => (
        <div key={g.id} className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground"><g.icon className="w-3.5 h-3.5" />{g.label}</h3>
          <ul className="grid sm:grid-cols-2 gap-2">
            {RECIPES.filter((r) => r.group === g.id).map((r) => {
              const rule = m.rules.find((x) => x.name === r.name);
              const c = chosen(r);
              return (
                <li key={r.name} className={`rounded-xl border bg-card p-3.5 flex flex-col gap-2.5 ${rule?.enabled ? "border-indigo-300 dark:border-indigo-800" : ""}`}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 mr-auto">
                      <p className="text-sm font-medium">{r.name}</p>
                      <p className="text-xs text-muted-foreground">{r.blurb}</p>
                    </div>
                    {rule && (
                      <label className="flex items-center gap-1.5 text-xs font-medium shrink-0">
                        <input type="checkbox" role="switch" className="switch" checked={rule.enabled} onChange={() => toggle(rule)} aria-label={`${r.name} on or off`} />
                        {rule.enabled ? <span className="text-indigo-600 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />On</span> : "Off"}
                      </label>
                    )}
                  </div>
                  {rule ? (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground mt-auto">
                      {rule.actions.map((a, i) => <span key={i} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5">{a.type === "email_customer" ? <><Mail className="w-3 h-3" />Email</> : a.type === "whatsapp_customer" ? <span title={a.templateName ? `Approved template ${String(a.templateName)}: delivered any time` : "Plain text: only reaches customers who messaged you in the last 24 hours"} className="inline-flex items-center gap-1"><MessageCircle className="w-3 h-3" />WhatsApp{a.templateName ? <CheckCircle2 className="w-3 h-3 text-green-600" /> : <span className="text-amber-600">· 24h</span>}</span> : <><Users className="w-3 h-3" />Team</>}</span>)}
                      <span className="mr-auto">{rule.runs} sent</span>
                      <button className="-my-1.5 px-2 py-1.5 rounded-md text-indigo-600 hover:underline hover:bg-muted" onClick={() => onCustomise({ id: rule.id, name: rule.name, trigger: rule.trigger, config: rule.config, actions: rule.actions, enabled: rule.enabled })}>Edit</button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5 mt-auto">
                      {r.email && <label className={chip}><input type="checkbox" className="sr-only" checked={c.email} onChange={(e) => setPick({ ...pick, [r.name]: { ...c, email: e.target.checked } })} /><Mail className="w-3 h-3" />Email</label>}
                      {r.whatsapp && <label className={chip}><input type="checkbox" className="sr-only" checked={c.whatsapp} onChange={(e) => setPick({ ...pick, [r.name]: { ...c, whatsapp: e.target.checked } })} /><MessageCircle className="w-3 h-3" />WhatsApp</label>}
                      {r.team && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs text-muted-foreground"><Users className="w-3 h-3" />Team</span>}
                      <button className="ml-auto text-xs text-muted-foreground hover:text-foreground hover:underline" onClick={() => { const d = recipeDraft(r, c, approved); onCustomise(d.actions.length ? d : recipeDraft(r, { email: true, whatsapp: true }, approved)); }}>Customise</button>
                      <button className={btnPrimary + " !py-1.5 !px-3 text-xs"} disabled={busy === r.name} onClick={() => turnOn(r)}>{busy === r.name ? "…" : "Turn on"}</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">Reminders switched on after a template is approved use it automatically. You can still pick a different template under Edit → WhatsApp, or manage all templates in Core settings → WhatsApp.</p>
    </section>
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
          <SelectField className={input + " sm:w-auto"} value={draft.trigger} onChange={(e) => setDraft({ ...draft, trigger: e.target.value, config: {} })}>
            {m.triggers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </SelectField>
          {t?.days && (
            <span className="flex items-center gap-2 text-sm">
              <input className={input + " w-20"} type="number" min={t.days === "after" ? 1 : 0} max={365} value={draft.config.days ?? (t.days === "after" ? 1 : 2)}
                onChange={(e) => setDraft({ ...draft, config: { ...draft.config, days: Number(e.target.value) } })} />
              {t.daysText ?? `days ${t.days === "before" ? "before" : "after"} the due date`}
            </span>
          )}
          {t?.stage && (
            <SelectField className={input + " sm:w-auto"} value={draft.config.stageId ?? ""} onChange={(e) => setDraft({ ...draft, config: { ...draft.config, stageId: e.target.value } })}>
              <option value="">Choose a stage</option>
              {m.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </SelectField>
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
                <WaTemplateFields field={input} presetScope="invoice"
                  value={{ name: String(a.templateName ?? ""), language: String(a.language ?? "en"), params: Array.isArray(a.params) ? a.params as string[] : [] }}
                  onChange={value => setAction(i, { templateName: value.name, language: value.language, params: value.params })}
                  hint="Choose an approved template or leave it blank to use the free-text message. Ready-made templates can fill the matching invoice values." />
              </>
            )}
            {a.type === "email_customer" && (
              <>
                <L label="Subject"><input className={input} value={String(a.subject ?? "")} onChange={(e) => setAction(i, { subject: e.target.value })} /></L>
                <L label="Message"><textarea className={input + " resize-y"} rows={5} value={String(a.body ?? "")} onChange={(e) => setAction(i, { body: e.target.value })} /></L>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" role="switch" className="switch" checked={a.attachPdf !== false} onChange={(e) => setAction(i, { attachPdf: e.target.checked })} /> Attach the PDF</label>
              </>
            )}
            {a.type === "notify_team" && (
              <div className="grid sm:grid-cols-3 gap-2">
                <L label="Who">
                  <SelectField className={input} value={String(a.to ?? "creator")} onChange={(e) => setAction(i, { to: e.target.value })}>
                    <option value="creator">{app === "core" ? "The lead owner / document creator" : "Whoever made the document"}</option>
                    <option value="admins">All admins</option>
                    {m.team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </SelectField>
                </L>
                <div className="sm:col-span-2"><L label="Message"><input className={input} value={String(a.message ?? "")} onChange={(e) => setAction(i, { message: e.target.value })} /></L></div>
              </div>
            )}
            {a.type === "create_document" && (
              <div className="grid sm:grid-cols-3 gap-2">
                <L label="Create">
                  <SelectField className={input} value={String(a.docType ?? "quote")} onChange={(e) => setAction(i, { docType: e.target.value })}>
                    <option value="quote">A draft quote</option><option value="invoice">A draft invoice</option>
                  </SelectField>
                </L>
                <L label="Item description"><input className={input} value={String(a.itemText ?? "")} onChange={(e) => setAction(i, { itemText: e.target.value })} /></L>
                <L label="GST %">
                  <SelectField className={input} value={String(a.gstRate ?? 18)} onChange={(e) => setAction(i, { gstRate: Number(e.target.value) })}>
                    {[0, 5, 12, 18, 28].map((g) => <option key={g} value={g}>{g}%</option>)}
                  </SelectField>
                </L>
                <p className="sm:col-span-3 text-xs text-muted-foreground">Uses the lead&apos;s name, phone, email and deal value. It stays a draft so someone checks it before it goes out.</p>
              </div>
            )}
            {a.type === "move_lead" && (
              <L label="Move the lead to">
                <SelectField className={input + " sm:w-auto"} value={String(a.stageId ?? "")} onChange={(e) => setAction(i, { stageId: e.target.value })}>
                  <option value="">Choose a stage</option>
                  {m.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </SelectField>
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
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" role="switch" className="switch" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> Switched on</label>
        <button className={btnGhost} onClick={cancel}>Cancel</button>
      </div>
    </section>
  );
}
