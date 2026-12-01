/**
 * DBS Easy Inventory: manufacturing (part of DBS Easy Inventory).
 * A bill of materials (BOM) says what goes into a finished item; a work order makes some. Finishing (all or part of)
 * a work order takes the components out of stock and puts the finished goods in, at the components' cost plus any
 * extra cost (labour, power) on the BOM. Serial-tracked items can't be in a BOM; batch components go earliest expiry first.
 */
import { createId } from "@paralleldrive/cuid2";
import { getDb } from "@/lib/db";
import { emitInvEvent, items, locations, recordMove, type LowHit } from "@/lib/inventory-db";

export type BomLine = { id: string; itemId: string; name: string; unit: string | null; qty: number };
export type Bom = { id: string; itemId: string; itemName: string; unit: string | null; name: string; outputQty: number; extraCost: number; notes: string | null; active: boolean; lines: BomLine[]; unitCost: number };
export type WOStatus = "planned" | "in_progress" | "done" | "cancelled";
export type WO = {
  id: string; number: number; ref: string; bomId: string; itemId: string; itemName: string; unit: string | null; qty: number; produced: number; locationId: string; locationName: string;
  status: WOStatus; dueDate: string | null; notes: string | null; cost: number; createdBy: string | null; createdAt: string; updatedAt: string; overdue: boolean;
};

let ready = false;
function d() {
  const g = getDb();
  if (ready) return g;
  g.exec(`CREATE TABLE IF NOT EXISTS InvBom (
      id TEXT PRIMARY KEY, itemId TEXT NOT NULL, name TEXT NOT NULL, outputQty REAL NOT NULL DEFAULT 1, extraCost INTEGER NOT NULL DEFAULT 0, notes TEXT,
      active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS InvBomLine (id TEXT PRIMARY KEY, bomId TEXT NOT NULL, position INTEGER NOT NULL, itemId TEXT NOT NULL, qty REAL NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_invbomline ON InvBomLine(bomId);
    CREATE TABLE IF NOT EXISTS InvWO (
      id TEXT PRIMARY KEY, number INTEGER NOT NULL, bomId TEXT NOT NULL, itemId TEXT NOT NULL, qty REAL NOT NULL, produced REAL NOT NULL DEFAULT 0,
      locationId TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'planned', dueDate TEXT, notes TEXT, cost INTEGER NOT NULL DEFAULT 0,
      createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );`);
  ready = true;
  return g;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const woRef = (n: number) => `WO-${String(n).padStart(4, "0")}`;

type BomRow = Omit<Bom, "active" | "lines" | "unitCost" | "itemName" | "unit"> & { active: number };
function fullBom(r: BomRow): Bom {
  const it = items.get(r.itemId);
  const lines = (d().prepare("SELECT id, itemId, qty FROM InvBomLine WHERE bomId = ? ORDER BY position").all(r.id) as { id: string; itemId: string; qty: number }[])
    .map((l) => { const c = items.get(l.itemId); return { ...l, name: c?.name ?? "(removed item)", unit: c?.unit ?? null }; });
  const batchCost = lines.reduce((s, l) => s + l.qty * (items.get(l.itemId)?.costRate ?? 0), 0) + r.extraCost;
  return { ...r, active: !!r.active, itemName: it?.name ?? "(removed item)", unit: it?.unit ?? null, lines, unitCost: Math.round(batchCost / (r.outputQty || 1)) };
}

export type BomInput = { itemId: string; name: string; outputQty: number; extraCost: number; notes: string | null; lines: { itemId: string; qty: number }[] };
export function cleanBom(b: Record<string, unknown>): { error: string } | { v: BomInput } {
  const it = items.get(String(b.itemId ?? ""));
  if (!it?.active || !it.trackStock) return { error: "Choose the finished item (it must be tracked in stock)" };
  if (it.tracking === "serial") return { error: "Items with serial numbers can't be made with a BOM yet" };
  const outputQty = Number(b.outputQty ?? 1);
  if (!Number.isFinite(outputQty) || outputQty <= 0) return { error: "How many does one batch make?" };
  const extraCost = Math.round(Number(b.extraCost ?? 0));
  if (!Number.isFinite(extraCost) || extraCost < 0) return { error: "Extra cost must be 0 or more" };
  const lines: BomInput["lines"] = [];
  for (const l of (Array.isArray(b.lines) ? b.lines : []).slice(0, 100) as { itemId?: unknown; qty?: unknown }[]) {
    const c = items.get(String(l?.itemId ?? ""));
    if (!c?.active || !c.trackStock) return { error: "Every component must be an item tracked in stock" };
    if (c.id === it.id) return { error: "An item can't be a component of itself" };
    if (c.tracking === "serial") return { error: `${c.name} has serial numbers: it can't be a BOM component yet` };
    const qty = Number(l?.qty);
    if (!Number.isFinite(qty) || qty <= 0) return { error: `Enter how much ${c.name} goes in` };
    if (lines.some((x) => x.itemId === c.id)) return { error: `${c.name} is listed twice` };
    lines.push({ itemId: c.id, qty: r3(qty) });
  }
  if (!lines.length) return { error: "Add at least one component" };
  const name = (typeof b.name === "string" && b.name.trim().slice(0, 120)) || it.name;
  return { v: { itemId: it.id, name, outputQty: r3(outputQty), extraCost, notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 1000) || null : null, lines } };
}

function writeBomLines(bomId: string, lines: BomInput["lines"]) {
  const g = d();
  g.prepare("DELETE FROM InvBomLine WHERE bomId = ?").run(bomId);
  const ins = g.prepare("INSERT INTO InvBomLine (id, bomId, position, itemId, qty) VALUES (?,?,?,?,?)");
  lines.forEach((l, i) => ins.run(createId(), bomId, i, l.itemId, l.qty));
}

export const boms = {
  list(all = false): Bom[] { return (d().prepare(`SELECT * FROM InvBom ${all ? "" : "WHERE active = 1"} ORDER BY name COLLATE NOCASE`).all() as BomRow[]).map(fullBom); },
  get(id: string): Bom | null { const r = d().prepare("SELECT * FROM InvBom WHERE id = ?").get(id) as BomRow | undefined; return r ? fullBom(r) : null; },
  create(v: BomInput): Bom {
    const id = createId(), now = new Date().toISOString();
    d().transaction(() => {
      d().prepare("INSERT INTO InvBom (id, itemId, name, outputQty, extraCost, notes, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?)").run(id, v.itemId, v.name, v.outputQty, v.extraCost, v.notes, now, now);
      writeBomLines(id, v.lines);
    })();
    return boms.get(id)!;
  },
  update(id: string, v: BomInput): Bom {
    d().transaction(() => {
      d().prepare("UPDATE InvBom SET itemId=?, name=?, outputQty=?, extraCost=?, notes=?, updatedAt=? WHERE id=?").run(v.itemId, v.name, v.outputQty, v.extraCost, v.notes, new Date().toISOString(), id);
      writeBomLines(id, v.lines);
    })();
    return boms.get(id)!;
  },
  archive(id: string) { d().prepare("UPDATE InvBom SET active = 0, updatedAt = ? WHERE id = ?").run(new Date().toISOString(), id); },
};

type WORow = Omit<WO, "ref" | "itemName" | "unit" | "locationName" | "overdue">;
function fullWO(r: WORow): WO {
  const it = items.get(r.itemId);
  return { ...r, ref: woRef(r.number), itemName: it?.name ?? "", unit: it?.unit ?? null, locationName: locations.get(r.locationId)?.name ?? "",
    overdue: (r.status === "planned" || r.status === "in_progress") && !!r.dueDate && r.dueDate < today() };
}

/** What making `qty` needs from each component, and what's at the location */
export function needs(bom: Bom, qty: number, locationId: string) {
  return bom.lines.map((l) => {
    const it = items.get(l.itemId);
    const need = r3((l.qty * qty) / (bom.outputQty || 1));
    const have = it?.byLocation[locationId] ?? 0;
    return { itemId: l.itemId, name: l.name, unit: l.unit, need, have, short: r3(Math.max(0, need - have)), costRate: it?.costRate ?? 0 };
  });
}

export const workOrders = {
  list(f: { status?: string } = {}): WO[] {
    const where = f.status === "open" ? "WHERE status IN ('planned','in_progress')" : f.status ? "WHERE status = ?" : "";
    return (d().prepare(`SELECT * FROM InvWO ${where} ORDER BY number DESC LIMIT 500`).all(...(f.status && f.status !== "open" ? [f.status] : [])) as WORow[]).map(fullWO);
  },
  get(id: string): WO | null { const r = d().prepare("SELECT * FROM InvWO WHERE id = ?").get(id) as WORow | undefined; return r ? fullWO(r) : null; },
  create(v: { bomId: string; qty: number; locationId: string; dueDate: string | null; notes: string | null }, userId: string | null): WO | string {
    const bom = boms.get(v.bomId);
    if (!bom?.active) return "Choose what to make";
    if (!Number.isFinite(v.qty) || v.qty <= 0) return "Enter how many to make";
    if (!locations.get(v.locationId)?.active) return "Choose where it's made";
    const g = d(), id = createId(), now = new Date().toISOString();
    const number = ((g.prepare("SELECT max(number) n FROM InvWO").get() as { n: number | null }).n ?? 0) + 1;
    g.prepare("INSERT INTO InvWO (id, number, bomId, itemId, qty, locationId, dueDate, notes, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, number, bom.id, bom.itemId, r3(v.qty), v.locationId, v.dueDate, v.notes, userId, now, now);
    return workOrders.get(id)!;
  },
  setStatus(id: string, to: "in_progress" | "cancelled" | "done"): WO | string {
    const w = workOrders.get(id);
    if (!w) return "Not found";
    if (to === "in_progress" && w.status !== "planned") return "Already started";
    if (to === "cancelled" && (w.produced > 0 || !["planned", "in_progress"].includes(w.status))) return w.produced > 0 ? "Some has been made: close it instead" : "Already finished";
    if (to === "done" && (w.status !== "in_progress" || w.produced <= 0)) return "Nothing has been made yet";
    d().prepare("UPDATE InvWO SET status = ?, updatedAt = ? WHERE id = ?").run(to, new Date().toISOString(), id);
    return workOrders.get(id)!;
  },
  /** Made `qty` (all or part): components out, finished goods in at cost. One transaction. */
  produce(id: string, p: { qty: number; date: string; batchNo?: string | null; expiry?: string | null; note?: string | null }, userId: string | null): { wo: WO; low: LowHit[] } | { error: string } {
    const w = workOrders.get(id);
    if (!w) return { error: "Not found" };
    if (w.status !== "planned" && w.status !== "in_progress") return { error: "This work order is finished" };
    const bom = boms.get(w.bomId);
    if (!bom) return { error: "Its BOM no longer exists" };
    if (!Number.isFinite(p.qty) || p.qty <= 0) return { error: "Enter how many were made" };
    const fin = items.get(w.itemId);
    if (!fin) return { error: "The finished item no longer exists" };
    const left = r3(w.qty - w.produced);
    if (p.qty > left + 1e-9) return { error: `Only ${left}${fin.unit ? " " + fin.unit : ""} is left to make on this work order` };
    if (fin.tracking === "batch" && !(p.batchNo ?? "").trim()) return { error: "Enter the batch number for what was made" };
    const need = needs(bom, p.qty, w.locationId);
    const g = d();
    try {
      return g.transaction(() => {
        const note = [`${woRef(w.number)} · ${bom.name}`, p.note].filter(Boolean).join(" · ");
        const out = recordMove({ kind: "out", date: p.date, locationId: w.locationId, refType: "wo", refId: w.id, note: `${note} · used`, lines: need.map((n) => ({ itemId: n.itemId, qty: n.need })) }, userId);
        if ("error" in out) throw new Error(out.error);
        const cost = Math.round(need.reduce((s, n) => s + n.need * n.costRate, 0) + (bom.extraCost * p.qty) / (bom.outputQty || 1));
        const unitCost = Math.round(cost / p.qty);
        const inn = recordMove({ kind: "in", date: p.date, locationId: w.locationId, refType: "wo", refId: w.id, note: `${note} · made`,
          lines: [{ itemId: w.itemId, qty: r3(p.qty), costRate: unitCost, batchNo: p.batchNo ?? null, expiry: p.expiry ?? null }] }, userId);
        if ("error" in inn) throw new Error(inn.error);
        const produced = r3(w.produced + p.qty);
        const status = produced >= w.qty - 1e-9 ? "done" : "in_progress";
        g.prepare("UPDATE InvWO SET produced = ?, cost = cost + ?, status = ?, updatedAt = ? WHERE id = ?").run(produced, cost, status, new Date().toISOString(), w.id);
        if (status === "done") emitInvEvent("wo_done", w.id, `${woRef(w.number)}: ${r3(produced)} ${fin.unit ?? ""} ${fin.name}`.replace("  ", " "));
        return { wo: workOrders.get(id)!, low: [...out.low, ...inn.low] };
      })();
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Couldn't save" };
    }
  },
  counts() {
    const r = d().prepare("SELECT sum(status IN ('planned','in_progress')) open, sum(status IN ('planned','in_progress') AND dueDate IS NOT NULL AND dueDate < ?) late FROM InvWO").get(today()) as { open: number | null; late: number | null };
    return { open: r.open ?? 0, late: r.late ?? 0 };
  },
};
