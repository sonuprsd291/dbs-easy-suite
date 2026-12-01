/**
 * Recurring invoices: a saved invoice (customer + items) that becomes a real tax invoice on a
 * schedule (weekly, monthly, quarterly, half-yearly, yearly), and can go to the customer by email
 * and/or WhatsApp on its own.
 *
 * - Runs every minute from instrumentation.ts; makes invoices from 9 am team time on the due day.
 * - Never back-fills: if the server was off for days, it makes one invoice today and moves on.
 * - Item text can carry the period: {this_month} {last_month} {month} {month_short} {year} {period} {next_month} {next_month_year} {date}.
 * - Monthly schedules keep the start date's day (31st becomes the month's last day).
 */
import { createId } from "@paralleldrive/cuid2";
import { getDb } from "@/lib/db";
import db from "@/lib/db";
import { createInvoice, getInvoice, getInvoiceDefaults, issueBlock, setStatus, type InvoiceInput } from "@/lib/invoice-db";
import { emailDocument, whatsappDocument } from "@/lib/invoice-send";
import { notify } from "@/lib/notifications";
import { dayKey, teamTz } from "@/lib/projects-db";
import { advance, FREQUENCIES, upcoming, fillPeriod, type Frequency } from "@/lib/recurring-dates";
export { advance, FREQUENCIES, upcoming, fillPeriod, type Frequency };

export type Template = Omit<InvoiceInput, "type" | "issueDate" | "dueDate">;
export interface Recurring {
  id: string; name: string; active: boolean; template: Template;
  frequency: Frequency; startDate: string; nextDate: string; endDate: string | null; maxCount: number | null; count: number;
  dueDays: number; issueAs: "send" | "draft"; sendEmail: boolean; sendWhatsApp: boolean;
  lastInvoiceId: string | null; lastRunAt: string | null; lastResult: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string;
}

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`
      CREATE TABLE IF NOT EXISTS RecurringInvoice (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, template TEXT NOT NULL,
        frequency TEXT NOT NULL, startDate TEXT NOT NULL, nextDate TEXT NOT NULL, endDate TEXT, maxCount INTEGER, count INTEGER NOT NULL DEFAULT 0,
        dueDays INTEGER NOT NULL DEFAULT 7, issueAs TEXT NOT NULL DEFAULT 'send', sendEmail INTEGER NOT NULL DEFAULT 1, sendWhatsApp INTEGER NOT NULL DEFAULT 0,
        lastInvoiceId TEXT, lastRunAt TEXT, lastResult TEXT, createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_recurring_next ON RecurringInvoice(active, nextDate);
    `);
    try { getInvoice("__none__"); } catch { /* invoice tables created lazily */ }
    if (!(g.prepare("PRAGMA table_info(Invoice)").all() as { name: string }[]).some((c) => c.name === "recurringId")) g.exec("ALTER TABLE Invoice ADD COLUMN recurringId TEXT");
    ready = true;
  }
  return g;
}

type Raw = Omit<Recurring, "active" | "template" | "sendEmail" | "sendWhatsApp"> & { active: number; template: string; sendEmail: number; sendWhatsApp: number };
const parse = (r: Raw): Recurring => ({ ...r, active: !!r.active, sendEmail: !!r.sendEmail, sendWhatsApp: !!r.sendWhatsApp, template: JSON.parse(r.template) });

const anchor = (r: Pick<Recurring, "startDate">) => Number(r.startDate.slice(8, 10));

// ── storage ──────────────────────────────────────────────────────────────────

export type RecurringInput = Pick<Recurring, "name" | "template" | "frequency" | "startDate" | "endDate" | "maxCount" | "dueDays" | "issueAs" | "sendEmail" | "sendWhatsApp" | "active">;

export const recurring = {
  list(): (Recurring & { upcoming: string[] })[] {
    return (d().prepare("SELECT * FROM RecurringInvoice ORDER BY active DESC, nextDate").all() as Raw[]).map(parse).map((r) => ({ ...r, upcoming: r.active ? upcoming(r, 3) : [] }));
  },
  get(id: string): Recurring | null {
    const r = d().prepare("SELECT * FROM RecurringInvoice WHERE id = ?").get(id) as Raw | undefined;
    return r ? parse(r) : null;
  },
  create(v: RecurringInput, userId: string | null): Recurring {
    const id = createId(), now = new Date().toISOString();
    // A start date already passed starts from the next one on the schedule (today counts)
    let next = v.startDate;
    const today = dayKey();
    while (next < today) next = advance(next, v.frequency, Number(v.startDate.slice(8, 10)));
    d().prepare(`INSERT INTO RecurringInvoice (id, name, active, template, frequency, startDate, nextDate, endDate, maxCount, dueDays, issueAs, sendEmail, sendWhatsApp, createdBy, createdAt, updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, v.name, v.active ? 1 : 0, JSON.stringify(v.template), v.frequency, v.startDate, next, v.endDate, v.maxCount,
      v.dueDays, v.issueAs, v.sendEmail ? 1 : 0, v.sendWhatsApp ? 1 : 0, userId, now, now);
    return recurring.get(id)!;
  },
  update(id: string, v: Partial<RecurringInput>): Recurring | null {
    const cur = recurring.get(id);
    if (!cur) return null;
    const m = { ...cur, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) } as Recurring;
    // A changed schedule restarts from its start date (or the next date on it from today)
    let next = cur.nextDate;
    if (v.startDate !== undefined && v.startDate !== cur.startDate || v.frequency !== undefined && v.frequency !== cur.frequency) {
      next = m.startDate;
      const today = dayKey();
      while (next < today) next = advance(next, m.frequency, anchor(m));
    }
    d().prepare(`UPDATE RecurringInvoice SET name=?, active=?, template=?, frequency=?, startDate=?, nextDate=?, endDate=?, maxCount=?, dueDays=?, issueAs=?, sendEmail=?, sendWhatsApp=?, updatedAt=? WHERE id=?`)
      .run(m.name, m.active ? 1 : 0, JSON.stringify(m.template), m.frequency, m.startDate, next, m.endDate, m.maxCount, m.dueDays, m.issueAs, m.sendEmail ? 1 : 0, m.sendWhatsApp ? 1 : 0, new Date().toISOString(), id);
    return recurring.get(id);
  },
  remove(id: string) { d().prepare("DELETE FROM RecurringInvoice WHERE id = ?").run(id); },
  invoices(id: string) {
    return d().prepare("SELECT id, number, issueDate, total, paid, status FROM Invoice WHERE recurringId = ? ORDER BY issueDate DESC LIMIT 24").all(id) as { id: string; number: string; issueDate: string; total: number; paid: number; status: string }[];
  },
};

// ── making the invoice ───────────────────────────────────────────────────────

/** Make (and if set, send) this period's invoice. `forDate` is the schedule date it is for. */
export async function makeInvoice(r: Recurring, forDate: string, opts: { advanceSchedule: boolean }) {
  const g = d();
  const today = dayKey();
  const a = anchor(r);
  const t = r.template;
  const input: InvoiceInput = {
    ...t, type: "invoice", issueDate: today,
    dueDate: new Date(Date.parse(today + "T00:00:00Z") + Math.max(0, r.dueDays) * 864e5).toISOString().slice(0, 10),
    items: t.items.map((it) => ({ ...it, description: fillPeriod(it.description, forDate, r.frequency, a) })),
    notes: t.notes ? fillPeriod(t.notes, forDate, r.frequency, a) : t.notes ?? getInvoiceDefaults().notes ?? null,
    terms: t.terms ?? getInvoiceDefaults().terms ?? null,
  };
  const inv = createInvoice(input, r.createdBy);
  g.prepare("UPDATE Invoice SET recurringId = ? WHERE id = ?").run(r.id, inv.id);

  const results: string[] = [];
  let failed = false;
  const blocked = r.issueAs === "send" ? issueBlock(inv) : null;
  if (blocked) { results.push(`Kept as a draft: ${blocked}`); failed = true; }
  else if (r.issueAs === "send") {
    setStatus(inv.id, "sent");
    const fresh = getInvoice(inv.id)!;
    if (r.sendEmail) {
      const e = await emailDocument(fresh);
      results.push(e.ok ? `Emailed ${e.to}` : `Email not sent: ${e.error}`); failed ||= !e.ok;
    }
    if (r.sendWhatsApp) {
      const w = await whatsappDocument(fresh, null, undefined, { userId: r.createdBy });
      results.push(w.ok ? `WhatsApp sent to ${w.to}` : `WhatsApp not sent: ${w.error}`); failed ||= !w.ok;
    }
    if (!r.sendEmail && !r.sendWhatsApp) results.push("Issued (not sent: no channel chosen)");
  } else results.push("Draft made for you to check and send");

  // Move the schedule on, past today (no back-filling)
  const count = r.count + 1;
  let next = r.nextDate, active = r.active;
  if (opts.advanceSchedule) {
    next = advance(forDate, r.frequency, a);
    while (next <= today) next = advance(next, r.frequency, a);
  }
  if ((r.maxCount && count >= r.maxCount) || (r.endDate && next > r.endDate)) active = false;
  const summary = `${inv.number}: ${results.join(" · ")}`;
  g.prepare("UPDATE RecurringInvoice SET count = ?, nextDate = ?, active = ?, lastInvoiceId = ?, lastRunAt = ?, lastResult = ?, updatedAt = ? WHERE id = ?")
    .run(count, next, active ? 1 : 0, inv.id, new Date().toISOString(), summary.slice(0, 500), new Date().toISOString(), r.id);

  // Tell whoever set it up: always for drafts and failures, so nothing silently goes missing
  const who = r.createdBy && db.user.findById(r.createdBy)?.active ? [r.createdBy] : db.user.findAll().filter((u) => u.active && u.role === "admin").map((u) => u.id);
  if (r.issueAs === "draft" || failed) {
    await notify(who, { kind: "task", title: failed ? `Recurring invoice ${inv.number}: sending failed` : `Recurring invoice ${inv.number} ready to check`, body: `${r.name} · ${results.join(" · ")}`, url: `/invoicing/invoices/${inv.id}` });
  }
  return { invoice: getInvoice(inv.id)!, results, failed };
}

const hourNow = () => { try { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: teamTz(), hour: "2-digit", hour12: false }).format(new Date())) % 24; } catch { return new Date().getUTCHours(); } };

let running = false;
/** Called every minute: make every invoice that's due today (from 9 am team time). */
export async function runRecurringInvoices() {
  if (running) return;
  running = true;
  try {
    if (hourNow() < 9) return;
    const today = dayKey();
    const due = (d().prepare("SELECT * FROM RecurringInvoice WHERE active = 1 AND nextDate <= ? ORDER BY nextDate LIMIT 20").all(today) as Raw[]).map(parse);
    for (const r of due) {
      // Claim it first (move nextDate on) so two runs can never make it twice
      const claimed = d().prepare("UPDATE RecurringInvoice SET nextDate = ? WHERE id = ? AND nextDate = ? AND active = 1").run(advance(r.nextDate, r.frequency, anchor(r)), r.id, r.nextDate).changes;
      if (!claimed) continue;
      try { await makeInvoice(r, r.nextDate, { advanceSchedule: true }); }
      catch (e) {
        console.warn("[recurring]", e);
        d().prepare("UPDATE RecurringInvoice SET lastRunAt = ?, lastResult = ? WHERE id = ?").run(new Date().toISOString(), `Failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500), r.id);
      }
    }
  } finally {
    running = false;
  }
}
