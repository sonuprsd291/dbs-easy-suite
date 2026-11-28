/**
 * Repair Service pack: storage. Its own tables, linked to the CRM by leadId; the base never reads them.
 * Tables are created the first time the pack is used.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { jobCode, type JobPart, type JobStatus, type RepairJob } from "./shared";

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
    ready = true;
  }
  return g;
}

type Row = Omit<RepairJob, "parts" | "code"> & { parts: string };
const prefix = () => (db.settings.get("repair.prefix") || "JOB").replace(/[^A-Za-z0-9-]/g, "").slice(0, 8) || "JOB";
function parseParts(raw: string): JobPart[] {
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}
const toJob = (r: Row, p = prefix()): RepairJob => ({ ...r, estimate: Number(r.estimate) || 0, parts: parseParts(r.parts), code: jobCode(p, r.number) });

export const repairDb = {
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
      .all(...args, Math.min(f.limit ?? 2000, 5000)) as Row[];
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
        technicianId, estimate, diagnosis, parts, promisedAt, receivedAt, createdBy, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, n, data.leadId, data.deviceType ?? "Laptop", data.brand ?? null, data.model ?? null, data.serial ?? null, data.issue ?? "",
          data.accessories ?? null, data.condition ?? null, data.warranty ?? "none", data.technicianId ?? null, data.estimate ?? 0,
          data.diagnosis ?? null, JSON.stringify(data.parts ?? []), data.promisedAt ?? null, now, data.createdBy, now, now);
    }).immediate();
    return this.get(id)!;
  },
  update(id: string, patch: Partial<Omit<RepairJob, "id" | "number" | "code" | "leadId" | "createdAt">>): RepairJob | null {
    const cols = ["deviceType", "brand", "model", "serial", "issue", "accessories", "condition", "warranty", "status", "technicianId",
      "estimate", "diagnosis", "parts", "promisedAt", "readyAt", "deliveredAt", "invoiceId"] as const;
    const sets: string[] = [], args: unknown[] = [];
    for (const c of cols) {
      if (!(c in patch)) continue;
      sets.push(`${c} = ?`);
      const v = (patch as Record<string, unknown>)[c];
      args.push(c === "parts" ? JSON.stringify(v ?? []) : v ?? null);
    }
    if (!sets.length) return this.get(id);
    d().prepare(`UPDATE RepairJob SET ${sets.join(", ")}, updatedAt = ? WHERE id = ?`).run(...args, new Date().toISOString(), id);
    return this.get(id);
  },
  remove(id: string) { d().prepare("DELETE FROM RepairJob WHERE id = ?").run(id); },
  statusCounts(technicianId?: string): Record<string, number> {
    const rows = d().prepare(`SELECT status, COUNT(*) AS n FROM RepairJob ${technicianId ? "WHERE technicianId = ?" : ""} GROUP BY status`)
      .all(...(technicianId ? [technicianId] : [])) as { status: JobStatus; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.status, r.n]));
  },
};
