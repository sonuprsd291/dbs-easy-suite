/**
 * Automations for Invoicing and for Core (rules that span apps). The CRM keeps its own engine
 * (lib/automations.ts) because its rules are built around leads.
 *
 * Same safety rules as the CRM engine: each (rule, event) is claimed in a log first so it runs
 * once, rules only react to things that happen after they were switched on, and a hung send
 * times out instead of blocking the others.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { getBrand } from "@/lib/config";
import { enabledModules } from "@/lib/licence";
import { formatINR } from "@/lib/gst";
import { createInvoice, getInvoice, type InvoiceFull } from "@/lib/invoice-db";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { notify } from "@/lib/notifications";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { fireStageConversions } from "@/lib/conversions";

export type RuleApp = "invoice" | "core";
type Obj = Record<string, unknown>;

/** What can start a rule, per app. `days` = the trigger takes a number of days. */
export const RULE_TRIGGERS: Record<RuleApp, { id: string; label: string; days?: "before" | "after"; daysText?: string; stage?: boolean; module?: string }[]> = {
  invoice: [
    { id: "invoice_sent", label: "An invoice is sent" },
    { id: "invoice_due_soon", label: "An invoice is due soon", days: "before" },
    { id: "invoice_overdue", label: "An invoice is overdue", days: "after" },
    { id: "payment_received", label: "A payment is recorded" },
    { id: "invoice_paid", label: "An invoice is fully paid" },
    { id: "quote_sent", label: "A quote is sent" },
    { id: "quote_no_reply", label: "A quote gets no reply", days: "after", daysText: "days after it was sent" },
    { id: "quote_expiring", label: "A quote is about to expire", days: "before" },
    { id: "quote_accepted", label: "A customer accepts a quote" },
    { id: "quote_declined", label: "A customer declines a quote" },
  ],
  core: [
    { id: "lead_stage_changed", label: "CRM: a lead moves to a stage", stage: true },
    { id: "quote_accepted", label: "Invoicing: a customer accepts a quote" },
    { id: "invoice_paid", label: "Invoicing: an invoice is fully paid" },
    { id: "inv_low", label: "Inventory: an item falls to its reorder level", module: "inventory" },
    { id: "inv_received", label: "Inventory: goods arrive on a purchase order", module: "inventory" },
    { id: "inv_wo_done", label: "Inventory: a work order is finished", module: "inventory" },
  ],
};

/** What a rule can do, per app. */
export const RULE_ACTIONS: Record<RuleApp, { id: string; label: string; module?: string }[]> = {
  invoice: [
    { id: "whatsapp_customer", label: "WhatsApp the customer" },
    { id: "email_customer", label: "Email the customer" },
    { id: "notify_team", label: "Notify the team" },
  ],
  core: [
    { id: "create_document", label: "Invoicing: create a draft quote or invoice for the lead" },
    { id: "move_lead", label: "CRM: move the lead to a stage" },
    { id: "draft_po", label: "Inventory: draft a purchase order for the item (low stock)", module: "inventory" },
    { id: "notify_team", label: "Notify the team" },
  ],
};

export interface Rule {
  id: string; app: RuleApp; name: string; enabled: boolean; trigger: string;
  config: Obj; actions: Obj[]; enabledAt: string | null; runs: number; lastRunAt: string | null; createdAt: string;
}

// ── storage ──────────────────────────────────────────────────────────────────

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`
      CREATE TABLE IF NOT EXISTS SuiteRule (
        id TEXT PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
        trigger TEXT NOT NULL, config TEXT NOT NULL DEFAULT '{}', actions TEXT NOT NULL DEFAULT '[]',
        enabledAt TEXT, runs INTEGER NOT NULL DEFAULT 0, lastRunAt TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS SuiteRuleLog (
        id TEXT PRIMARY KEY, ruleId TEXT NOT NULL, eventKey TEXT NOT NULL, invoiceId TEXT, leadId TEXT,
        status TEXT NOT NULL DEFAULT 'running', detail TEXT, createdAt TEXT NOT NULL,
        UNIQUE (ruleId, eventKey)
      );
      CREATE INDEX IF NOT EXISTS idx_suiterulelog_time ON SuiteRuleLog(createdAt);
    `);
    // Invoicing tables (and InvoiceEvent) exist before we query them
    try { getInvoice("__none__"); } catch { /* created lazily */ }
    ready = true;
  }
  return g;
}

type Row = Omit<Rule, "enabled" | "config" | "actions"> & { enabled: number; config: string; actions: string };
const parse = (r: Row): Rule => ({ ...r, enabled: !!r.enabled, config: JSON.parse(r.config || "{}"), actions: JSON.parse(r.actions || "[]") });

export const rules = {
  list(app?: RuleApp): Rule[] {
    const rows = (app ? d().prepare("SELECT * FROM SuiteRule WHERE app = ? ORDER BY createdAt").all(app) : d().prepare("SELECT * FROM SuiteRule ORDER BY createdAt").all()) as Row[];
    return rows.map(parse);
  },
  get(id: string): Rule | null {
    const r = d().prepare("SELECT * FROM SuiteRule WHERE id = ?").get(id) as Row | undefined;
    return r ? parse(r) : null;
  },
  create(app: RuleApp, v: { name: string; trigger: string; config: Obj; actions: Obj[]; enabled: boolean }): Rule {
    const id = createId(), now = new Date().toISOString();
    d().prepare("INSERT INTO SuiteRule (id, app, name, enabled, trigger, config, actions, enabledAt, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, app, v.name, v.enabled ? 1 : 0, v.trigger, JSON.stringify(v.config), JSON.stringify(v.actions), v.enabled ? now : null, now, now);
    return rules.get(id)!;
  },
  update(id: string, v: Partial<{ name: string; trigger: string; config: Obj; actions: Obj[]; enabled: boolean }>): Rule | null {
    const cur = rules.get(id);
    if (!cur) return null;
    const now = new Date().toISOString();
    // Switching on (again) starts from now, so it never catches up on old events
    const enabledAt = v.enabled === undefined ? cur.enabledAt : v.enabled ? (cur.enabled ? cur.enabledAt : now) : null;
    d().prepare("UPDATE SuiteRule SET name = ?, enabled = ?, trigger = ?, config = ?, actions = ?, enabledAt = ?, updatedAt = ? WHERE id = ?").run(
      v.name ?? cur.name, (v.enabled ?? cur.enabled) ? 1 : 0, v.trigger ?? cur.trigger, JSON.stringify(v.config ?? cur.config),
      JSON.stringify(v.actions ?? cur.actions), enabledAt, now, id);
    return rules.get(id);
  },
  remove(id: string) {
    d().prepare("DELETE FROM SuiteRule WHERE id = ?").run(id);
    d().prepare("DELETE FROM SuiteRuleLog WHERE ruleId = ?").run(id);
  },
  logs(app: RuleApp, limit = 50): { id: string; ruleId: string; ruleName: string; invoiceId: string | null; leadId: string | null; status: string; detail: string | null; createdAt: string }[] {
    return d().prepare(`SELECT l.*, r.name AS ruleName FROM SuiteRuleLog l JOIN SuiteRule r ON r.id = l.ruleId
      WHERE r.app = ? AND l.status != 'nomatch' ORDER BY l.createdAt DESC LIMIT ?`).all(app, limit) as never;
  },
};

// ── validation ───────────────────────────────────────────────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function cleanRule(app: RuleApp, b: Obj): { error: string } | { name: string; trigger: string; config: Obj; actions: Obj[]; enabled: boolean } {
  const name = str(b.name, 80);
  if (!name) return { error: "Give the automation a name" };
  const trig = RULE_TRIGGERS[app].find((t) => t.id === b.trigger);
  if (!trig) return { error: "Choose when it should run" };
  const raw = (b.config && typeof b.config === "object" ? b.config : {}) as Obj;
  const config: Obj = {};
  if (trig.days) {
    const days = Math.round(Number(raw.days));
    if (!Number.isFinite(days) || days < 0 || days > 365) return { error: "Days must be between 0 and 365" };
    config.days = days;
  }
  if (trig.stage) {
    const stageId = str(raw.stageId, 60);
    if (!stageId || !db.stage.findById(stageId)) return { error: "Choose the stage" };
    config.stageId = stageId;
  }
  const rawActions = Array.isArray(b.actions) ? (b.actions as Obj[]) : [];
  if (rawActions.length < 1) return { error: "Add at least one action" };
  if (rawActions.length > 6) return { error: "Up to 6 actions per automation" };
  const actions: Obj[] = [];
  for (const a of rawActions) {
    const type = str(a?.type, 40);
    if (!RULE_ACTIONS[app].some((x) => x.id === type)) return { error: "Unknown action" };
    if (type === "whatsapp_customer") {
      const tpl = str(a.templateName, 120);
      if (tpl) {
        if (!/^[a-z0-9_]+$/.test(tpl)) return { error: "Template name must be the exact approved name (lowercase letters, numbers, underscores)" };
        actions.push({ type, templateName: tpl, language: str(a.language, 10) || "en", params: (Array.isArray(a.params) ? a.params : []).slice(0, 10).map((x) => str(x, 300)) });
      } else {
        const text = str(a.text, 1000);
        if (!text) return { error: "Write the WhatsApp message, or enter an approved template name" };
        actions.push({ type, text });
      }
    } else if (type === "email_customer") {
      const subject = str(a.subject, 200), body = str(a.body, 5000);
      if (!subject || !body) return { error: "The email needs a subject and a message" };
      actions.push({ type, subject, body, attachPdf: a.attachPdf !== false });
    } else if (type === "notify_team") {
      const to = str(a.to, 60) || "creator";
      if (!["creator", "admins"].includes(to) && !db.user.findById(to)?.active) return { error: "Choose who to notify" };
      const message = str(a.message, 500);
      if (!message) return { error: "Write the notification message" };
      actions.push({ type, to, message });
    } else if (type === "create_document") {
      const docType = a.docType === "invoice" ? "invoice" : "quote";
      const gst = Number(a.gstRate ?? 18);
      if (!Number.isFinite(gst) || gst < 0 || gst > 28) return { error: "GST must be between 0 and 28" };
      actions.push({ type, docType, itemText: str(a.itemText, 200) || "Services as discussed", gstRate: gst });
    } else if (type === "draft_po") {
      if (b.trigger !== "inv_low") return { error: "A purchase order can only be drafted when an item falls low" };
      actions.push({ type });
    } else if (type === "move_lead") {
      const stageId = str(a.stageId, 60);
      if (!stageId || !db.stage.findById(stageId)) return { error: "Choose the stage to move the lead to" };
      actions.push({ type, stageId });
    }
  }
  return { name, trigger: trig.id, config, actions, enabled: b.enabled !== false };
}

// ── finding events ───────────────────────────────────────────────────────────

type Ev = { key: string; invoiceId: string | null; leadId: string | null; inv?: { kind: string; refId: string; title: string } };
const INV_TRIGGER: Record<string, string> = { inv_low: "low", inv_received: "received", inv_wo_done: "wo_done" };
const BATCH = 25;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (date: string, n: number) => new Date(Date.parse(date + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const notLogged = (keyExpr: string) => `NOT EXISTS (SELECT 1 FROM SuiteRuleLog g WHERE g.ruleId = ? AND g.eventKey = ${keyExpr})`;

const EVENT_KIND: Record<string, { kind: string; type: "invoice" | "quote" }> = {
  invoice_sent: { kind: "sent", type: "invoice" }, quote_sent: { kind: "sent", type: "quote" },
  payment_received: { kind: "payment", type: "invoice" }, invoice_paid: { kind: "paid", type: "invoice" },
  quote_accepted: { kind: "accepted", type: "quote" }, quote_declined: { kind: "declined", type: "quote" },
};

function findEvents(r: Rule): Ev[] {
  const g = d();
  if (!r.enabledAt) return [];
  if (INV_TRIGGER[r.trigger]) {
    try {
      return (g.prepare(`SELECT id, kind, refId, title FROM InvEvent WHERE kind = ? AND createdAt > ? AND ${notLogged("'inv:'||InvEvent.id")} ORDER BY createdAt LIMIT ${BATCH}`)
        .all(INV_TRIGGER[r.trigger], r.enabledAt, r.id) as { id: string; kind: string; refId: string; title: string }[])
        .map((x) => ({ key: `inv:${x.id}`, invoiceId: null, leadId: null, inv: { kind: x.kind, refId: x.refId, title: x.title } }));
    } catch { return []; }
  }
  const ev = EVENT_KIND[r.trigger];
  if (ev) {
    return (g.prepare(`SELECT e.id, e.invoiceId, i.leadId FROM InvoiceEvent e JOIN Invoice i ON i.id = e.invoiceId
      WHERE e.kind = ? AND i.type = ? AND e.createdAt > ? AND ${notLogged("'ev:'||e.id")} ORDER BY e.createdAt LIMIT ${BATCH}`)
      .all(ev.kind, ev.type, r.enabledAt, r.id) as { id: string; invoiceId: string; leadId: string | null }[])
      .map((x) => ({ key: `ev:${x.id}`, invoiceId: x.invoiceId, leadId: x.leadId }));
  }
  const days = Number(r.config.days) || 0;
  const startDay = r.enabledAt.slice(0, 10);
  const t = today();
  if (r.trigger === "invoice_overdue" || r.trigger === "invoice_due_soon" || r.trigger === "quote_expiring") {
    const isQuote = r.trigger === "quote_expiring";
    const statuses = isQuote ? "('sent')" : "('sent','partial')";
    // The day this fires for each document; only days on/after the rule was switched on count
    const rows = g.prepare(`SELECT id, leadId, dueDate FROM Invoice WHERE type = ? AND status IN ${statuses} AND dueDate IS NOT NULL
      ${isQuote ? "AND convertedToId IS NULL" : "AND paid < total"}`).all(isQuote ? "quote" : "invoice") as { id: string; leadId: string | null; dueDate: string }[];
    const out: Ev[] = [];
    for (const x of rows) {
      const fireOn = r.trigger === "invoice_overdue" ? addDays(x.dueDate, Math.max(1, days)) : addDays(x.dueDate, -days);
      if (fireOn > t || fireOn < startDay) continue;
      if (r.trigger !== "invoice_overdue" && t > x.dueDate) continue; // already past due: "soon" no longer applies
      const key = `${r.trigger}:${x.id}:${x.dueDate}:${days}`;
      if (g.prepare("SELECT 1 FROM SuiteRuleLog WHERE ruleId = ? AND eventKey = ?").get(r.id, key)) continue;
      out.push({ key, invoiceId: x.id, leadId: x.leadId });
      if (out.length >= BATCH) break;
    }
    return out;
  }
  if (r.trigger === "quote_no_reply") {
    // Still "sent" (not accepted, declined or turned into an invoice) N days after it went out
    const rows = g.prepare(`SELECT id, leadId, sentAt FROM Invoice WHERE type = 'quote' AND status = 'sent' AND convertedToId IS NULL
      AND sentAt IS NOT NULL AND archivedAt IS NULL`).all() as { id: string; leadId: string | null; sentAt: string }[];
    const out: Ev[] = [];
    for (const x of rows) {
      const fireOn = addDays(x.sentAt.slice(0, 10), Math.max(1, days));
      if (fireOn > t || fireOn < startDay) continue;
      const key = `quote_no_reply:${x.id}:${days}`;
      if (g.prepare("SELECT 1 FROM SuiteRuleLog WHERE ruleId = ? AND eventKey = ?").get(r.id, key)) continue;
      out.push({ key, invoiceId: x.id, leadId: x.leadId });
      if (out.length >= BATCH) break;
    }
    return out;
  }
  if (r.trigger === "lead_stage_changed") {
    return (g.prepare(`SELECT id, stageChangedAt FROM Lead WHERE stageId = ? AND stageChangedAt > ?
      AND ${notLogged("'stage:'||Lead.id||':'||Lead.stageChangedAt")} ORDER BY stageChangedAt LIMIT ${BATCH}`)
      .all(String(r.config.stageId), r.enabledAt, r.id) as { id: string; stageChangedAt: string }[])
      .map((x) => ({ key: `stage:${x.id}:${x.stageChangedAt}`, invoiceId: null, leadId: x.id }));
  }
  return [];
}

// ── running ──────────────────────────────────────────────────────────────────

type Step = { ok: boolean | "skip"; msg: string };
const base = () => (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");

function render(tpl: string, inv: InvoiceFull | null, lead: { name: string; company: string | null; stageId: string } | null): string {
  const vars: Record<string, string> = {
    customer: inv?.customerName ?? lead?.company ?? lead?.name ?? "",
    number: inv?.number ?? "",
    total: inv ? formatINR(inv.total) : "",
    balance: inv ? formatINR(Math.max(0, inv.total - inv.paid)) : "",
    due_date: inv?.dueDate ? new Date(inv.dueDate + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "",
    link: inv && base() ? `${base()}/i/${inv.publicToken}` : "",
    business: inv?.seller.name || getBrand().name,
    lead: lead?.name ?? "",
    stage: lead ? db.stage.findById(lead.stageId)?.name ?? "" : "",
  };
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? "");
}

async function runAction(a: Obj, r: Rule, inv: InvoiceFull | null, leadId: string | null, stock?: Ev["inv"]): Promise<Step> {
  const t = String(a.type);
  const lead = leadId ? db.lead.findById(leadId) : null;
  try {
    if (stock) {
      const url = stock.kind === "low" ? `/inventory/items/${stock.refId}` : stock.kind === "received" ? `/inventory/purchases/${stock.refId}` : `/inventory/production/${stock.refId}`;
      const text = (s: string) => s.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => (k === "item" || k === "detail" ? stock.title : k === "business" ? getBrand().name : ""));
      if (t === "notify_team") {
        const admins = db.user.findAll().filter((u) => u.active && u.role === "admin").map((u) => u.id);
        const to = a.to === "admins" || a.to === "creator" ? admins : [String(a.to)];
        await notify(to, { kind: "stock", title: r.name, body: text(String(a.message)) || stock.title, url });
        return { ok: true, msg: "Team notified" };
      }
      if (t === "draft_po") {
        const { draftPOForItem } = await import("@/lib/inventory-purchase");
        const res = draftPOForItem(stock.refId);
        return "error" in res ? { ok: "skip", msg: res.error } : { ok: true, msg: `Draft ${res.ref} made` };
      }
      return { ok: "skip", msg: "Not available for stock events" };
    }
    if (t === "whatsapp_customer") {
      if (!inv?.customerPhone) return { ok: "skip", msg: "WhatsApp skipped (no customer phone)" };
      const params = Array.isArray(a.params) ? (a.params as unknown[]).map((x) => render(String(x), inv, lead)) : [];
      const res = a.templateName
        ? await sendWhatsAppText(inv.customerPhone, `[Template ${a.templateName}] ${params.join(" | ")}`, { name: String(a.templateName), language: String(a.language || "en"), params }, inv.leadId ?? undefined, "auto")
        : await sendWhatsAppText(inv.customerPhone, render(String(a.text), inv, lead), undefined, inv.leadId ?? undefined, "auto");
      return res.ok ? { ok: true, msg: "WhatsApp sent" } : { ok: false, msg: `WhatsApp failed: ${res.error}` };
    }
    if (t === "email_customer") {
      if (!inv?.customerEmail) return { ok: "skip", msg: "Email skipped (no customer email)" };
      if (!isMailConfigured()) return { ok: false, msg: "Email failed (SMTP isn't set up in Core settings)" };
      const subject = render(String(a.subject), inv, lead), text = render(String(a.body), inv, lead);
      const attachments = a.attachPdf !== false
        ? [{ filename: `${inv.number.replace(/[^\w.-]+/g, "-")}.pdf`, content: await renderInvoicePdf(inv, { color: getBrand().color }), contentType: "application/pdf" }]
        : undefined;
      await sendMail({ to: inv.customerEmail, subject, text, replyTo: inv.seller.email || undefined, attachments,
        html: `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(text)}</div>` });
      return { ok: true, msg: "Email sent" };
    }
    if (t === "notify_team") {
      const admins = db.user.findAll().filter((u) => u.active && u.role === "admin").map((u) => u.id);
      const to = a.to === "admins" ? admins : a.to === "creator" ? (inv?.createdBy ? [inv.createdBy] : lead?.assignedTo ? [lead.assignedTo] : admins) : [String(a.to)];
      await notify(to, { kind: "task", title: r.name, body: render(String(a.message), inv, lead), url: inv ? `/invoicing/invoices/${inv.id}` : lead ? `/crm/leads/${lead.id}` : "/" });
      return { ok: true, msg: "Team notified" };
    }
    if (t === "create_document") {
      if (!lead) return { ok: "skip", msg: "Skipped (no lead)" };
      const docType = a.docType === "invoice" ? "invoice" : "quote";
      const rupees = Number(lead.value) || 0;
      const doc = createInvoice({
        type: docType, leadId: lead.id, contactId: (lead as { contactId?: string | null }).contactId ?? null,
        customerName: lead.company || lead.name, customerPhone: lead.phone, customerEmail: lead.email,
        issueDate: today(), items: [{ description: String(a.itemText || "Services as discussed"), qty: 1, rate: Math.round(rupees * 100), gstRate: Number(a.gstRate ?? 18) }],
      }, null);
      db.leadNote.add(lead.id, null, `Draft ${docType} ${doc.number} created (automation “${r.name}”)`, "system");
      const who = lead.assignedTo ? [lead.assignedTo] : db.user.findAll().filter((u) => u.active && u.role === "admin").map((u) => u.id);
      await notify(who, { kind: "task", title: `Draft ${docType} ready to check`, body: `${doc.number} · ${doc.customerName}`, url: `/invoicing/invoices/${doc.id}` });
      return { ok: true, msg: `Draft ${docType} ${doc.number} created` };
    }
    if (t === "move_lead") {
      const target = lead ?? (inv?.leadId ? db.lead.findById(inv.leadId) : null);
      if (!target) return { ok: "skip", msg: "Skipped (no lead linked)" };
      const st = db.stage.findById(String(a.stageId));
      if (!st) return { ok: false, msg: "Move failed (stage was deleted)" };
      if (target.stageId === st.id) return { ok: "skip", msg: `Lead already in ${st.name}` };
      const updated = db.lead.update(target.id, { stageId: st.id });
      db.leadNote.add(target.id, null, `Moved to ${st.name} (automation “${r.name}”)`, "system");
      fireStageConversions(updated).catch((e) => console.warn("[conversions]", e));
      return { ok: true, msg: `Lead moved to ${st.name}` };
    }
  } catch (e) {
    return { ok: false, msg: `${t.replace(/_/g, " ")} failed: ${e instanceof Error ? e.message : "error"}` };
  }
  return { ok: "skip", msg: "Unknown action" };
}

const ACTION_TIMEOUT_MS = Number(process.env.AUTOMATION_ACTION_TIMEOUT_MS) || 60_000;
function withTimeout(p: Promise<Step>, label: string): Promise<Step> {
  let timer: ReturnType<typeof setTimeout>;
  const to = new Promise<Step>((res) => { timer = setTimeout(() => res({ ok: false, msg: `${label}: timed out after ${ACTION_TIMEOUT_MS / 1000}s` }), ACTION_TIMEOUT_MS); });
  return Promise.race([p.catch((e): Step => ({ ok: false, msg: `${label}: ${String(e)}` })), to]).finally(() => clearTimeout(timer));
}

async function execute(r: Rule, ev: Ev) {
  const g = d();
  const logId = createId(), now = new Date().toISOString();
  const claimed = g.prepare("INSERT OR IGNORE INTO SuiteRuleLog (id, ruleId, eventKey, invoiceId, leadId, status, createdAt) VALUES (?,?,?,?,?, 'running', ?)")
    .run(logId, r.id, ev.key, ev.invoiceId, ev.leadId, now).changes;
  if (!claimed) return;
  const finish = (status: string, detail: string) => {
    g.prepare("UPDATE SuiteRuleLog SET status = ?, detail = ? WHERE id = ?").run(status, detail.slice(0, 500), logId);
    if (status !== "nomatch") g.prepare("UPDATE SuiteRule SET runs = runs + 1, lastRunAt = ? WHERE id = ?").run(now, r.id);
  };
  const inv = ev.invoiceId ? getInvoice(ev.invoiceId) : null;
  if (ev.invoiceId && !inv) { finish("skipped", "Document no longer exists"); return; }
  if (inv?.status === "cancelled") { finish("skipped", "Skipped: document cancelled"); return; }
  const lead = ev.leadId ? db.lead.findById(ev.leadId) : null;
  if ((lead as { isDemo?: number } | null)?.isDemo) { finish("skipped", "Skipped: sample lead"); return; }
  const steps: Step[] = [];
  for (const a of r.actions) steps.push(await withTimeout(runAction(a, r, inv, ev.leadId, ev.inv), String(a.type)));
  const failed = steps.some((s) => s.ok === false), none = steps.every((s) => s.ok === "skip");
  finish(failed ? "failed" : none ? "skipped" : "ok", steps.map((s) => s.msg).join(" · "));
}

let running = false;
/** One pass over every enabled Invoicing and Core rule. Safe to call repeatedly. */
export async function runSuiteAutomations() {
  if (running) return;
  running = true;
  try {
    const modules = enabledModules();
    for (const r of rules.list()) {
      if (!r.enabled) continue;
      const source = r.trigger === "lead_stage_changed" ? "crm" : INV_TRIGGER[r.trigger] ? "inventory" : "invoice";
      if (!modules.includes(source)) continue;
      if (r.actions.some((a) => a.type === "move_lead" && !modules.includes("crm")
        || a.type === "create_document" && !modules.includes("invoice"))) continue;
      for (const ev of findEvents(r)) await execute(r, ev);
    }
  } finally {
    running = false;
  }
}
