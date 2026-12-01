/**
 * DBS Easy Inventory: purchases. Suppliers are the Accounts vendor list (one list for the whole suite), purchase orders
 * live here, receiving goods books stock in at the order's price, and the received goods can become a bill in Accounts.
 *
 * PO status: draft → ordered → partial → received. A PO can be cancelled before anything arrives, or closed short
 * (nothing more expected) after some did.
 */
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { accounts, vendors, type Vendor } from "@/lib/accounts-db";
import { emitInvEvent, items, listMoves, locations, recordMove, type LowHit } from "@/lib/inventory-db";

export type POStatus = "draft" | "pending" | "ordered" | "partial" | "received" | "cancelled" | "closed";
export type POLine = { id: string; itemId: string; name: string; unit: string | null; qty: number; rate: number; gstRate: number; received: number; billed: number };
export type PO = {
  id: string; number: number; ref: string; vendorId: string; vendorName: string; vendorGstin: string | null; date: string; expectedDate: string | null; locationId: string;
  status: POStatus; notes: string | null; billIds: string[]; createdBy: string | null; createdAt: string; updatedAt: string;
};
export type POFull = PO & { lines: POLine[]; subtotal: number; tax: number; total: number; receivedValue: number; toBill: number; locationName: string; overdue: boolean };

let ready = false;
function d() {
  const g = getDb();
  if (ready) return g;
  g.exec(`CREATE TABLE IF NOT EXISTS InvPO (
      id TEXT PRIMARY KEY, number INTEGER NOT NULL, vendorId TEXT NOT NULL, vendorName TEXT NOT NULL, vendorGstin TEXT, date TEXT NOT NULL, expectedDate TEXT,
      locationId TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', notes TEXT, billIds TEXT NOT NULL DEFAULT '[]', createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_invpo_vendor ON InvPO(vendorId);
    CREATE TABLE IF NOT EXISTS InvPOLine (
      id TEXT PRIMARY KEY, poId TEXT NOT NULL, position INTEGER NOT NULL, itemId TEXT NOT NULL, name TEXT NOT NULL, unit TEXT,
      qty REAL NOT NULL, rate INTEGER NOT NULL DEFAULT 0, gstRate REAL NOT NULL DEFAULT 0, received REAL NOT NULL DEFAULT 0, billed REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_invpoline_po ON InvPOLine(poId);
    CREATE INDEX IF NOT EXISTS idx_invpoline_item ON InvPOLine(itemId);`);
  ready = true;
  return g;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const poRef = (n: number) => `PO-${String(n).padStart(4, "0")}`;
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
type PORow = Omit<PO, "billIds" | "ref"> & { billIds: string };

function full(r: PORow): POFull {
  const lines = d().prepare("SELECT id, itemId, name, unit, qty, rate, gstRate, received, billed FROM InvPOLine WHERE poId = ? ORDER BY position").all(r.id) as POLine[];
  const amt = (q: number, l: POLine) => Math.round(q * l.rate);
  const subtotal = lines.reduce((s, l) => s + amt(l.qty, l), 0);
  const tax = lines.reduce((s, l) => s + Math.round((amt(l.qty, l) * l.gstRate) / 100), 0);
  const open = r.status === "ordered" || r.status === "partial";
  return {
    ...r, ref: poRef(r.number), billIds: JSON.parse(r.billIds || "[]"), lines, subtotal, tax, total: subtotal + tax,
    receivedValue: lines.reduce((s, l) => s + amt(l.received, l), 0), toBill: lines.reduce((s, l) => s + amt(Math.max(0, l.received - l.billed), l), 0),
    locationName: locations.get(r.locationId)?.name ?? "", overdue: open && !!r.expectedDate && r.expectedDate < today(),
  };
}

export type POInput = { vendorId: string; date: string; expectedDate: string | null; locationId: string; notes: string | null; lines: { itemId: string; qty: number; rate: number; gstRate: number }[] };

/** Check a PO from a request. Prices in paise. */
export function cleanPO(b: Record<string, unknown>): { error: string } | { v: POInput; vendor: Vendor } {
  const vendor = vendors.get(String(b.vendorId ?? ""));
  if (!vendor || vendor.archived) return { error: "Choose the supplier" };
  const isD = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  const date = isD(b.date) ? b.date : today();
  const expectedDate = isD(b.expectedDate) ? b.expectedDate : null;
  if (expectedDate && expectedDate < date) return { error: "The expected date can't be before the order date" };
  const loc = locations.get(String(b.locationId ?? ""));
  if (!loc?.active) return { error: "Choose where the goods will arrive" };
  const raw = Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]).slice(0, 200) : [];
  const lines: POInput["lines"] = [];
  for (const l of raw) {
    const it = items.get(String(l?.itemId ?? ""));
    if (!it?.active || !it.trackStock) return { error: "One of the items isn't tracked in stock" };
    const qty = Number(l?.qty), rate = Math.round(Number(l?.rate ?? it.costRate)), gstRate = l?.gstRate === undefined ? it.gstRate : Number(l.gstRate);
    if (!Number.isFinite(qty) || qty <= 0) return { error: `Enter a quantity for ${it.name}` };
    if (!Number.isFinite(rate) || rate < 0) return { error: `Check the price for ${it.name}` };
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 40) return { error: `Check the GST for ${it.name}` };
    if (lines.some((x) => x.itemId === it.id)) return { error: `${it.name} is on the order twice` };
    lines.push({ itemId: it.id, qty: r3(qty), rate, gstRate });
  }
  if (!lines.length) return { error: "Add at least one item" };
  return { v: { vendorId: vendor.id, date, expectedDate, locationId: loc.id, notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 1000) || null : null, lines }, vendor };
}

function writeLines(poId: string, lines: POInput["lines"]) {
  const g = d();
  g.prepare("DELETE FROM InvPOLine WHERE poId = ?").run(poId);
  const ins = g.prepare("INSERT INTO InvPOLine (id, poId, position, itemId, name, unit, qty, rate, gstRate) VALUES (?,?,?,?,?,?,?,?,?)");
  lines.forEach((l, i) => { const it = items.get(l.itemId)!; ins.run(createId(), poId, i, l.itemId, it.name, it.unit, l.qty, l.rate, l.gstRate); });
}

export const purchases = {
  list(f: { status?: string; vendorId?: string; itemId?: string; q?: string } = {}): POFull[] {
    const where: string[] = [], args: string[] = [];
    if (f.status === "open") where.push("status IN ('draft','pending','ordered','partial')");
    else if (f.status) { where.push("status = ?"); args.push(f.status); }
    if (f.vendorId) { where.push("vendorId = ?"); args.push(f.vendorId); }
    if (f.itemId) { where.push("id IN (SELECT poId FROM InvPOLine WHERE itemId = ?)"); args.push(f.itemId); }
    if (f.q) { where.push("(vendorName LIKE ? OR notes LIKE ? OR id IN (SELECT poId FROM InvPOLine WHERE name LIKE ?))"); args.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`); }
    return (d().prepare(`SELECT * FROM InvPO ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY number DESC LIMIT 1000`).all(...args) as PORow[]).map(full);
  },
  get(id: string): POFull | null {
    const r = d().prepare("SELECT * FROM InvPO WHERE id = ?").get(id) as PORow | undefined;
    return r ? full(r) : null;
  },
  create(v: POInput, vendor: Vendor, status: "draft" | "ordered" | "pending", userId: string | null): POFull {
    const g = d(), id = createId(), now = new Date().toISOString();
    g.transaction(() => {
      const number = ((g.prepare("SELECT max(number) n FROM InvPO").get() as { n: number | null }).n ?? 0) + 1;
      g.prepare(`INSERT INTO InvPO (id, number, vendorId, vendorName, vendorGstin, date, expectedDate, locationId, status, notes, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, number, vendor.id, vendor.name, vendor.gstin, v.date, v.expectedDate, v.locationId, status, v.notes, userId, now, now);
      writeLines(id, v.lines);
    })();
    return purchases.get(id)!;
  },
  /** Only while nothing has arrived */
  update(id: string, v: POInput, vendor: Vendor): POFull | string {
    const cur = purchases.get(id);
    if (!cur) return "Not found";
    if (!["draft", "pending", "ordered"].includes(cur.status) || cur.lines.some((l) => l.received > 0)) return "Goods have already arrived on this order, so it can't be changed. Close it and make a new one.";
    d().transaction(() => {
      d().prepare("UPDATE InvPO SET vendorId=?, vendorName=?, vendorGstin=?, date=?, expectedDate=?, locationId=?, notes=?, updatedAt=? WHERE id=?")
        .run(vendor.id, vendor.name, vendor.gstin, v.date, v.expectedDate, v.locationId, v.notes, new Date().toISOString(), id);
      writeLines(id, v.lines);
    })();
    return purchases.get(id)!;
  },
  /** An ordered PO edited above the approval limit goes back to waiting for an admin */
  backToApproval(id: string) {
    d().prepare("UPDATE InvPO SET status = 'pending', updatedAt = ? WHERE id = ? AND status = 'ordered'").run(new Date().toISOString(), id);
    return purchases.get(id)!;
  },
  setStatus(id: string, to: "ordered" | "cancelled" | "closed" | "draft" | "pending"): POFull | string {
    const cur = purchases.get(id);
    if (!cur) return "Not found";
    const got = cur.lines.some((l) => l.received > 0);
    if (to === "pending" && cur.status !== "draft") return "Only a draft can be sent for approval";
    if (to === "ordered" && cur.status !== "draft" && cur.status !== "pending") return "Only a draft can be marked as ordered";
    if (to === "draft" && cur.status !== "ordered" && cur.status !== "pending") return "Only an ordered PO can go back to draft";
    if (to === "draft" && got) return "Goods have already arrived";
    if (to === "cancelled" && (got || !["draft", "pending", "ordered"].includes(cur.status))) return got ? "Goods have already arrived: close it instead" : "This order is already finished";
    if (to === "closed" && cur.status !== "partial") return "Only a part-received order can be closed";
    d().prepare("UPDATE InvPO SET status = ?, updatedAt = ? WHERE id = ?").run(to, new Date().toISOString(), id);
    return purchases.get(id)!;
  },
  /** Goods arrived: book them into stock at the order's price, and move the PO on. */
  /** `upToOrdered`: refuse more than is still expected on each line */
  receive(id: string, r: { date: string; locationId: string; note: string | null; lines: { lineId: string; qty: number; serials?: string[]; batchNo?: string | null; expiry?: string | null }[] }, userId: string | null, opts: { upToOrdered?: boolean } = {}): { po: POFull; number: number; low: LowHit[] } | { error: string } {
    const g = d();
    const cur = purchases.get(id);
    if (!cur) return { error: "Not found" };
    if (cur.status !== "ordered" && cur.status !== "partial") return { error: cur.status === "draft" ? "Mark the order as sent to the supplier first" : "This order is finished" };
    const take = r.lines.map((x) => (x.serials?.length ? { ...x, qty: x.serials.length } : x)).filter((x) => x.qty > 0);
    if (!take.length) return { error: "Enter what arrived" };
    for (const x of take) {
      const l = cur.lines.find((y) => y.id === x.lineId);
      if (!l) return { error: "Unknown line" };
      if (!Number.isFinite(x.qty)) return { error: `Check the quantity for ${l.name}` };
    }
    try {
      return g.transaction(() => {
        if (opts.upToOrdered) {
          // Read again inside the transaction, so two saves at once can't both take the same remaining quantity
          const now = purchases.get(id)!;
          const asked = new Map<string, number>();
          for (const x of take) asked.set(x.lineId, (asked.get(x.lineId) ?? 0) + x.qty);
          for (const [lineId, q] of asked) {
            const l = now.lines.find((y) => y.id === lineId)!;
            const left = r3(Math.max(0, l.qty - l.received));
            if (q > left + 1e-9) throw new Error(left > 0 ? `Only ${left}${l.unit ? " " + l.unit : ""} of ${l.name} is still expected on this order` : `All of ${l.name} has already arrived`);
          }
        }
        const mv = recordMove({
          kind: "purchase", date: r.date, locationId: r.locationId, refType: "po", refId: id,
          note: [`${poRef(cur.number)} · ${cur.vendorName}`, r.note].filter(Boolean).join(" · "),
          lines: take.map((x) => { const l = cur.lines.find((y) => y.id === x.lineId)!; return { itemId: l.itemId, qty: x.qty, costRate: l.rate, serials: x.serials, batchNo: x.batchNo, expiry: x.expiry }; }),
        }, userId);
        if ("error" in mv) throw new Error(mv.error);
        const upd = g.prepare("UPDATE InvPOLine SET received = received + ? WHERE id = ?");
        for (const x of take) upd.run(r3(x.qty), x.lineId);
        const after = purchases.get(id)!;
        const all = after.lines.every((l) => l.received >= l.qty - 1e-9);
        g.prepare("UPDATE InvPO SET status = ?, updatedAt = ? WHERE id = ?").run(all ? "received" : "partial", new Date().toISOString(), id);
        emitInvEvent("received", id, `${poRef(cur.number)} · ${cur.vendorName}${all ? "" : " (part)"}`);
        return { po: purchases.get(id)!, number: mv.number, low: mv.low };
      })();
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Couldn't save" };
    }
  },
  receipts(id: string) { return listMoves({ refType: "po", refId: id, limit: 1000 }); },
  /** Mark received quantities as billed (after the bill is made in Accounts) */
  markBilled(id: string, billId: string) {
    const g = d();
    g.transaction(() => {
      g.prepare("UPDATE InvPOLine SET billed = received WHERE poId = ?").run(id);
      const cur = g.prepare("SELECT billIds FROM InvPO WHERE id = ?").get(id) as { billIds: string };
      const ids = [...JSON.parse(cur.billIds || "[]"), billId];
      g.prepare("UPDATE InvPO SET billIds = ?, updatedAt = ? WHERE id = ?").run(JSON.stringify(ids), new Date().toISOString(), id);
    })();
  },
  /** Ordered but not yet arrived, per item */
  onOrder(): Record<string, number> {
    const rows = d().prepare(`SELECT l.itemId, sum(max(l.qty - l.received, 0)) q FROM InvPOLine l JOIN InvPO p ON p.id = l.poId WHERE p.status IN ('ordered','partial') GROUP BY l.itemId`).all() as { itemId: string; q: number }[];
    return Object.fromEntries(rows.map((r) => [r.itemId, r3(r.q)]));
  },
  /** The supplier an item was last ordered from */
  lastSupplier(): Record<string, string> {
    const rows = d().prepare(`SELECT l.itemId, p.vendorId FROM InvPOLine l JOIN InvPO p ON p.id = l.poId WHERE p.status != 'cancelled' ORDER BY p.number`).all() as { itemId: string; vendorId: string }[];
    return Object.fromEntries(rows.map((r) => [r.itemId, r.vendorId]));
  },
  counts() {
    const r = d().prepare(`SELECT sum(status IN ('draft','pending')) drafts, sum(status IN ('ordered','partial')) open, sum(status IN ('ordered','partial') AND expectedDate IS NOT NULL AND expectedDate < ?) late FROM InvPO`).get(today()) as { drafts: number | null; open: number | null; late: number | null };
    return { drafts: r.drafts ?? 0, open: r.open ?? 0, late: r.late ?? 0 };
  },
};

/**
 * What to reorder: tracked items at or below their reorder level (or out of stock), less what's already on order.
 * Suggests ordering back up to twice the reorder level. Grouped by the item's usual supplier, else the last one ordered from.
 */
export function reorderPlan() {
  const onOrder = purchases.onOrder();
  const last = purchases.lastSupplier();
  const list = items.list().filter((i) => i.low || i.qty <= 0).map((i) => {
    const oo = onOrder[i.id] ?? 0;
    const target = i.reorderLevel > 0 ? i.reorderLevel * 2 : 0;
    const suggest = r3(Math.max(0, target - i.qty - oo));
    return { id: i.id, name: i.name, sku: i.sku, unit: i.unit, qty: i.qty, reorderLevel: i.reorderLevel, onOrder: oo, suggest, costRate: i.costRate, gstRate: i.gstRate, supplierId: i.supplierId ?? last[i.id] ?? null };
  }).filter((x) => x.suggest > 0 || (x.reorderLevel === 0 && x.onOrder === 0));
  return list;
}

/** The account a stock purchase is booked to in Accounts (the Stock-type asset account, "Inventory Asset") */
export function stockAccountId(): string | null {
  return accounts.list().find((a) => a.sub === "stock" && !a.archived)?.id ?? null;
}

export const purchaseSettings = () => ({ terms: db.settings.get("inventory.poTerms") || "" });

/** Purchase orders above this total (paise) need an admin's approval before they go to the supplier; 0 = no approval */
export const approvalLimit = () => Math.max(0, Number(db.settings.get("inventory.poApproveAbove")) || 0);

/** Automation: a draft PO for one low item, from its usual (or last) supplier, unless one is already open for it */
export function draftPOForItem(itemId: string): { ref: string } | { error: string } {
  const plan = reorderPlan().find((x) => x.id === itemId);
  const it = items.get(itemId);
  if (!it) return { error: "Item not found" };
  if (purchases.list({ itemId, status: "open" }).length) return { error: "An order for it is already open" };
  const supplierId = plan?.supplierId ?? it.supplierId;
  const vendor = supplierId ? vendors.get(supplierId) : null;
  if (!vendor) return { error: `No usual supplier set for ${it.name}` };
  const qty = Math.max(1, plan?.suggest ?? 0);
  const po = purchases.create({ vendorId: vendor.id, date: today(), expectedDate: null, locationId: locations.list()[0].id, notes: "Drafted automatically: low stock",
    lines: [{ itemId, qty, rate: it.costRate, gstRate: it.gstRate }] }, vendor, "draft", null);
  return { ref: po.ref };
}
