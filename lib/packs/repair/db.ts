/**
 * Repair Service pack: storage. Its own tables, linked to the CRM by leadId; the base never reads them.
 * Tables are created the first time the pack is used.
 */
import { createId } from "@paralleldrive/cuid2";
import { randomBytes } from "crypto";
import db, { getDb } from "@/lib/db";
import { repairSettings } from "./settings";
import { firstStatus, jobCode, type JobPart, type JobStatus, type RepairJob } from "./shared";

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`
      CREATE TABLE IF NOT EXISTS RepairJob (
        id TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, leadId TEXT NOT NULL,
        deviceType TEXT NOT NULL DEFAULT 'Laptop', brand TEXT, model TEXT, serial TEXT,
        issue TEXT NOT NULL DEFAULT '', accessories TEXT, condition TEXT, warranty TEXT NOT NULL DEFAULT 'none',
        status TEXT NOT NULL DEFAULT 'received', technicianId TEXT, estimate REAL NOT NULL DEFAULT 0, diagnosis TEXT,
        parts TEXT NOT NULL DEFAULT '[]', promisedAt TEXT, receivedAt TEXT NOT NULL, readyAt TEXT, deliveredAt TEXT,
        invoiceId TEXT, createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_repairjob_lead ON RepairJob(leadId);
      CREATE INDEX IF NOT EXISTS idx_repairjob_status ON RepairJob(status);
      CREATE INDEX IF NOT EXISTS idx_repairjob_tech ON RepairJob(technicianId);
    `);
    const cols = (g.prepare("PRAGMA table_info(RepairJob)").all() as { name: string }[]).map((c) => c.name);
    for (const [c, t] of EXTRA_COLS) if (!cols.includes(c)) g.exec(`ALTER TABLE RepairJob ADD COLUMN ${c} ${t}`);
    g.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_repairjob_token ON RepairJob(publicToken)");
    g.exec(`CREATE TABLE IF NOT EXISTS RepairOutbox (id TEXT PRIMARY KEY, leadId TEXT NOT NULL, jobId TEXT NOT NULL, status TEXT NOT NULL, createdAt TEXT NOT NULL, sentAt TEXT);
      CREATE INDEX IF NOT EXISTS idx_repairoutbox_due ON RepairOutbox(sentAt, createdAt);
      CREATE TABLE IF NOT EXISTS RepairCustomer (leadId TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE)`);
    // Jobs from before public links: give them one
    for (const r of g.prepare("SELECT id FROM RepairJob WHERE publicToken IS NULL OR publicToken = ''").all() as { id: string }[])
      g.prepare("UPDATE RepairJob SET publicToken = ? WHERE id = ?").run(token(), r.id);
    ready = true;
  }
  return g;
}

const EXTRA_COLS: [string, string][] = [
  ["serviceType", "TEXT NOT NULL DEFAULT 'store'"], ["slotDate", "TEXT"], ["slot", "TEXT"], ["urgent", "INTEGER NOT NULL DEFAULT 0"],
  ["power", "TEXT NOT NULL DEFAULT ''"], ["liquid", "INTEGER NOT NULL DEFAULT 0"], ["physical", "INTEGER NOT NULL DEFAULT 0"], ["photoId", "TEXT"],
  ["diagCharge", "REAL NOT NULL DEFAULT 0"], ["onsiteAgreed", "INTEGER NOT NULL DEFAULT 0"], ["work", "TEXT"], ["warrantyDays", "INTEGER NOT NULL DEFAULT 0"],
  ["paymentMode", "TEXT"], ["paymentProofId", "TEXT"], ["publicToken", "TEXT"], ["errorMsg", "TEXT"],
];
const BOOL = ["urgent", "liquid", "physical", "onsiteAgreed"] as const;
const token = () => randomBytes(18).toString("base64url");

type Row = Omit<RepairJob, "parts" | "code" | (typeof BOOL)[number]> & { parts: string } & Record<(typeof BOOL)[number], number>;
const prefix = () => (db.settings.get("repair.prefix") || "JOB").replace(/[^A-Za-z0-9-]/g, "").slice(0, 8) || "JOB";
function parseParts(raw: string): JobPart[] {
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}
const toJob = (r: Row, p = prefix()): RepairJob => ({
  ...r, estimate: Number(r.estimate) || 0, diagCharge: Number(r.diagCharge) || 0, warrantyDays: Number(r.warrantyDays) || 0,
  urgent: !!r.urgent, liquid: !!r.liquid, physical: !!r.physical, onsiteAgreed: !!r.onsiteAgreed,
  parts: parseParts(r.parts), code: jobCode(p, r.number),
});

export const repairDb = {
  byToken(t: string): RepairJob | null {
    if (!t || t.length < 16) return null;
    const r = d().prepare("SELECT * FROM RepairJob WHERE publicToken = ?").get(t) as Row | undefined;
    return r ? toJob(r) : null;
  },
  get(id: string): RepairJob | null {
    const r = d().prepare("SELECT * FROM RepairJob WHERE id = ?").get(id) as Row | undefined;
    return r ? toJob(r) : null;
  },
  /** Newest first. Filters are applied in SQL; who may see what is applied by the caller. */
  list(f: { leadId?: string; status?: string[]; technicianId?: string; limit?: number } = {}): RepairJob[] {
    const where: string[] = [], args: unknown[] = [];
    if (f.leadId) { where.push("leadId = ?"); args.push(f.leadId); }
    if (f.technicianId) { where.push("technicianId = ?"); args.push(f.technicianId); }
    if (f.status?.length) { where.push(`status IN (${f.status.map(() => "?").join(",")})`); args.push(...f.status); }
    const rows = d().prepare(`SELECT * FROM RepairJob ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY receivedAt DESC LIMIT ?`)
      .all(...args, Math.min(f.limit ?? 2000, 100_000)) as Row[];
    const p = prefix();
    return rows.map((r) => toJob(r, p));
  },
  countByLead(leadIds: string[]): Map<string, number> {
    const m = new Map<string, number>();
    if (!leadIds.length) return m;
    for (const r of d().prepare(`SELECT leadId, COUNT(*) AS n FROM RepairJob WHERE leadId IN (${leadIds.map(() => "?").join(",")}) GROUP BY leadId`).all(...leadIds) as { leadId: string; n: number }[]) m.set(r.leadId, r.n);
    return m;
  },
  create(data: Partial<RepairJob> & { leadId: string; createdBy: string }): RepairJob {
    const g = d();
    const id = createId(), now = new Date().toISOString();
    g.transaction(() => {
      const n = ((g.prepare("SELECT MAX(number) AS n FROM RepairJob").get() as { n: number | null }).n ?? 0) + 1;
      g.prepare(`INSERT INTO RepairJob (id, number, leadId, deviceType, brand, model, serial, issue, accessories, condition, warranty, status,
        technicianId, estimate, diagnosis, parts, promisedAt, receivedAt, createdBy, createdAt, updatedAt, publicToken)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, n, data.leadId, data.deviceType ?? "Laptop", data.brand ?? null, data.model ?? null, data.serial ?? null, data.issue ?? "",
          data.accessories ?? null, data.condition ?? null, data.warranty ?? "none", data.status ?? firstStatus(data.serviceType, repairSettings().statuses), data.technicianId ?? null, data.estimate ?? 0,
          data.diagnosis ?? null, JSON.stringify(data.parts ?? []), data.promisedAt ?? null, now, data.createdBy, now, now, token());
    }).immediate();
    const extra = Object.fromEntries(EXTRA_COLS.map(([c]) => c).filter((c) => c !== "publicToken" && c in data).map((c) => [c, (data as Record<string, unknown>)[c]]));
    return Object.keys(extra).length ? this.update(id, extra as Partial<RepairJob>)! : this.get(id)!;
  },
  update(id: string, patch: Partial<Omit<RepairJob, "id" | "number" | "code" | "leadId" | "createdAt">>): RepairJob | null {
    const cols = ["deviceType", "brand", "model", "serial", "issue", "accessories", "condition", "warranty", "status", "technicianId",
      "estimate", "diagnosis", "parts", "promisedAt", "readyAt", "deliveredAt", "invoiceId",
      "serviceType", "slotDate", "slot", "urgent", "power", "liquid", "physical", "photoId", "diagCharge", "onsiteAgreed", "work", "warrantyDays",
      "paymentMode", "paymentProofId", "errorMsg"] as const;
    const sets: string[] = [], args: unknown[] = [];
    for (const c of cols) {
      if (!(c in patch)) continue;
      sets.push(`${c} = ?`);
      const v = (patch as Record<string, unknown>)[c];
      args.push(c === "parts" ? JSON.stringify(v ?? []) : (BOOL as readonly string[]).includes(c) ? (v ? 1 : 0) : v ?? null);
    }
    if (!sets.length) return this.get(id);
    d().prepare(`UPDATE RepairJob SET ${sets.join(", ")}, updatedAt = ? WHERE id = ?`).run(...args, new Date().toISOString(), id);
    return this.get(id);
  },
  /** Open jobs (not delivered or returned) on leads with these ids */
  openForLeads(leadIds: string[]): RepairJob[] {
    if (!leadIds.length) return [];
    return (d().prepare(`SELECT * FROM RepairJob WHERE leadId IN (${leadIds.map(() => "?").join(",")}) AND status NOT IN ('delivered', 'cancelled') ORDER BY receivedAt`).all(...leadIds) as Row[]).map((r) => toJob(r));
  },
  /** One link per customer, for the page with all their items */
  customerToken(leadId: string): string {
    const g = d();
    const r = g.prepare("SELECT token FROM RepairCustomer WHERE leadId = ?").get(leadId) as { token: string } | undefined;
    if (r) return r.token;
    const t = token();
    g.prepare("INSERT OR IGNORE INTO RepairCustomer (leadId, token) VALUES (?, ?)").run(leadId, t);
    return (g.prepare("SELECT token FROM RepairCustomer WHERE leadId = ?").get(leadId) as { token: string }).token;
  },
  leadByToken(t: string): string | null {
    if (!t || t.length < 16) return null;
    return (d().prepare("SELECT leadId FROM RepairCustomer WHERE token = ?").get(t) as { leadId: string } | undefined)?.leadId ?? null;
  },
  outboxAdd(leadId: string, jobId: string, status: string) {
    d().prepare("INSERT INTO RepairOutbox (id, leadId, jobId, status, createdAt) VALUES (?, ?, ?, ?, ?)").run(createId(), leadId, jobId, status, new Date().toISOString());
  },
  /** Unsent rows whose customer has been quiet since `before` (a newer change keeps the whole group waiting) */
  outboxDue(before: number): { id: string; leadId: string; jobId: string; status: string }[] {
    const cut = new Date(before).toISOString();
    return d().prepare(`SELECT o.id, o.leadId, o.jobId, o.status FROM RepairOutbox o WHERE o.sentAt IS NULL
      AND (SELECT MAX(createdAt) FROM RepairOutbox x WHERE x.leadId = o.leadId AND x.status = o.status AND x.sentAt IS NULL) < ? ORDER BY o.createdAt LIMIT 200`).all(cut) as { id: string; leadId: string; jobId: string; status: string }[];
  },
  outboxDone(ids: string[]) {
    if (!ids.length) return;
    d().prepare(`UPDATE RepairOutbox SET sentAt = ? WHERE id IN (${ids.map(() => "?").join(",")})`).run(new Date().toISOString(), ...ids);
  },
  /** Two customers were merged: their jobs, waiting messages and status link move to the one kept. Nothing to do if the pack was never used. */
  moveLead(fromId: string, intoId: string) {
    const g = getDb();
    if (!g.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'RepairJob'").get()) return;
    const x = d();
    x.transaction(() => {
      x.prepare("UPDATE RepairJob SET leadId = ? WHERE leadId = ?").run(intoId, fromId);
      x.prepare("UPDATE RepairOutbox SET leadId = ? WHERE leadId = ?").run(intoId, fromId);
      // One "all my items" link per customer: the kept customer's, else the merged one's (each job's own link always keeps working)
      if (x.prepare("SELECT 1 FROM RepairCustomer WHERE leadId = ?").get(intoId)) x.prepare("DELETE FROM RepairCustomer WHERE leadId = ?").run(fromId);
      else x.prepare("UPDATE RepairCustomer SET leadId = ? WHERE leadId = ?").run(intoId, fromId);
    })();
  },
  /** Every status some job is in */
  usedStatuses(): string[] { return (d().prepare("SELECT DISTINCT status FROM RepairJob").all() as { status: string }[]).map((r) => r.status); },
  remove(id: string) { d().prepare("DELETE FROM RepairJob WHERE id = ?").run(id); },
  statusCounts(technicianId?: string): Record<string, number> {
    const rows = d().prepare(`SELECT status, COUNT(*) AS n FROM RepairJob ${technicianId ? "WHERE technicianId = ?" : ""} GROUP BY status`)
      .all(...(technicianId ? [technicianId] : [])) as { status: JobStatus; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.status, r.n]));
  },
};
