/**
 * DBS Easy Inventory ⇄ the other apps. Each runs as a catch-up job (every minute, and before Inventory screens load),
 * so a missed event never leaves stock wrong:
 *
 *  - Billing: an issued invoice takes its stocked items out (lines matched to an item by name); cancelling it, or
 *    changing a line, books the difference back. Invoices made from repair jobs are skipped: the job's parts already
 *    took the stock.
 *  - Repair pack: parts on a repair job (matched by name) come out of stock; a cancelled job puts them back.
 *  - Accounts: every stock movement at cost posts a journal: sales and use → Cost of Goods Sold / Inventory Asset;
 *    counts and manual stock in → Inventory Asset against Cost of Goods Sold; opening stock against Opening Balance
 *    Offset. Goods received on a PO are left to the supplier bill. Transfers move nothing in the books.
 *
 * Only from the day each link was first switched on, so older invoices and jobs don't suddenly move stock.
 */
import db, { getDb } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { repairSettings } from "@/lib/packs/repair/settings";
import { isOpen } from "@/lib/packs/repair/shared";
import { items, locations, listMoves, recordMove, tracking, type ItemWithStock, type LowHit } from "@/lib/inventory-db";
import { alertLow } from "@/lib/inventory-api";

const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const linkOn = (k: "invoices" | "jobs" | "accounts") => db.settings.get(`inventory.link.${k}`) !== "0";

/** The date a link started (first run), so history before it is left alone */
function since(k: string): string {
  const key = `inventory.link.${k}.since`;
  let v = db.settings.get(key);
  if (!v) { v = istToday(); db.settings.set(key, v); }
  return v;
}

function locationFor(branchId: string | null | undefined): string {
  const ls = locations.list();
  return (branchId && ls.find((l) => l.branchId === branchId)?.id) || ls[0].id;
}

/**
 * Make stock booked against a document equal what it should be: books the difference out (or back in).
 * Each item is its own movement, so one item that can't move (e.g. a batch with too little left) doesn't hold up the rest.
 * Batch items: out takes the earliest expiry first, as far as there's stock (the rest follows on a later run);
 * back in returns to the batches this document took from.
 */
function reconcile(refType: string, refId: string, want: Map<string, number>, loc: string, date: string, note: string, tracked: Map<string, ItemWithStock>, low: LowHit[]) {
  const moves = listMoves({ refType, refId, limit: 5000 });
  const have = new Map<string, number>();
  for (const m of moves) have.set(m.itemId, r3((have.get(m.itemId) ?? 0) - m.qty));
  for (const id of new Set([...want.keys(), ...have.keys()])) {
    const diff = r3((want.get(id) ?? 0) - (have.get(id) ?? 0));
    const it = tracked.get(id) ?? items.get(id);
    if (!it || !it.trackStock || it.tracking === "serial" || Math.abs(diff) < 1e-9) continue; // serial pieces are picked by hand
    let lines: { itemId: string; qty: number; batchNo?: string }[] = [{ itemId: id, qty: Math.abs(diff) }];
    if (it.tracking === "batch" && diff > 0) {
      const here = r3(tracking.batches(id).reduce((s, b) => s + (b.byLocation[loc] ?? 0), 0));
      if (here <= 1e-9) continue;
      lines = [{ itemId: id, qty: Math.min(diff, here) }];
    } else if (it.tracking === "batch") {
      // Back into the batches it came from, latest first (moves come newest first)
      const taken = new Map<string, number>();
      for (const m of moves) if (m.itemId === id && m.batchNo) taken.set(m.batchNo, r3((taken.get(m.batchNo) ?? 0) - m.qty));
      let left = -diff;
      lines = [];
      for (const [batchNo, q] of taken) {
        if (q <= 1e-9 || left <= 1e-9) continue;
        const qty = r3(Math.min(q, left));
        lines.push({ itemId: id, qty, batchNo }); left = r3(left - qty);
      }
      if (!lines.length) continue;
    }
    const r = diff > 0
      ? recordMove({ kind: "out", date, locationId: loc, refType, refId, note, lines }, null, { force: true })
      : recordMove({ kind: "in", date: istToday(), locationId: loc, refType, refId, note: `${note} · changed or cancelled`, lines }, null, { force: true });
    if ("error" in r) console.warn(`[inventory] ${refType} ${refId}:`, r.error);
    else low.push(...r.low);
  }
}

const byName = (list: ItemWithStock[]) => new Map(list.map((i) => [i.name.trim().toLowerCase(), i]));

/**
 * Which item a document line was matched to, remembered the first time, so renaming the item later doesn't
 * make the line stop matching (and its stock come back).
 */
function lineMatcher(refType: string, names: Map<string, ItemWithStock>, tracked: Map<string, ItemWithStock>) {
  const g = getDb();
  g.exec("CREATE TABLE IF NOT EXISTS InvLinkName (refType TEXT NOT NULL, refId TEXT NOT NULL, line TEXT NOT NULL, itemId TEXT NOT NULL, PRIMARY KEY (refType, refId, line))");
  const get = g.prepare("SELECT itemId FROM InvLinkName WHERE refType = ? AND refId = ? AND line = ?");
  const put = g.prepare("INSERT OR IGNORE INTO InvLinkName (refType, refId, line, itemId) VALUES (?,?,?,?)");
  return (refId: string, name: string): ItemWithStock | undefined => {
    const line = name.trim().toLowerCase();
    const known = get.get(refType, refId, line) as { itemId: string } | undefined;
    if (known) return tracked.get(known.itemId) ?? items.get(known.itemId) ?? undefined;
    const it = names.get(line);
    if (it) put.run(refType, refId, line, it.id);
    return it;
  };
}

export function syncInvoiceStock() {
  if (!enabledModules().includes("invoice") || !linkOn("invoices")) return;
  const g = getDb();
  const from = since("invoices");
  const list = items.list();
  const names = byName(list), tracked = new Map(list.map((i) => [i.id, i]));
  const match = lineMatcher("invoice", names, tracked);
  const low: LowHit[] = [];
  let jobInvoices = new Set<string>();
  try { jobInvoices = new Set((g.prepare("SELECT invoiceId FROM RepairJob WHERE invoiceId IS NOT NULL").all() as { invoiceId: string }[]).map((r) => r.invoiceId)); } catch { /* no repair pack */ }
  const invs = g.prepare(`SELECT id, number, status, issueDate, customerName, branchId FROM Invoice WHERE type = 'invoice' AND issueDate >= ?`).all(from) as { id: string; number: string; status: string; issueDate: string; customerName: string; branchId: string | null }[];
  const booked = new Set((g.prepare("SELECT DISTINCT refId FROM InvMove WHERE refType = 'invoice'").all() as { refId: string }[]).map((r) => r.refId));
  for (const inv of invs) {
    if (jobInvoices.has(inv.id)) continue;
    const live = inv.status !== "draft" && inv.status !== "cancelled";
    if (!live && !booked.has(inv.id)) continue;
    const want = new Map<string, number>();
    if (live) {
      for (const l of g.prepare("SELECT description, qty FROM InvoiceItem WHERE invoiceId = ?").all(inv.id) as { description: string; qty: number }[]) {
        const it = match(inv.id, l.description.split("\n")[0]);
        if (it) want.set(it.id, r3((want.get(it.id) ?? 0) + l.qty));
      }
    }
    if (!want.size && !booked.has(inv.id)) continue;
    reconcile("invoice", inv.id, want, locationFor(inv.branchId), inv.issueDate, `Invoice ${inv.number} · ${inv.customerName}`, tracked, low);
  }
  alertLow(low);
}

export function syncJobParts() {
  if (!enabledModules().includes("repair") || !linkOn("jobs")) return;
  const g = getDb();
  const from = new Date(`${since("jobs")}T00:00:00+05:30`).toISOString(); // job times are UTC; the start day is India's
  let rows: { id: string; number: number; status: string; parts: string; leadId: string; createdAt: string; updatedAt: string }[] = [];
  // New jobs, and jobs still being worked on that change after the link is on (finished ones are left alone)
  try { rows = g.prepare("SELECT id, number, status, parts, leadId, createdAt, updatedAt FROM RepairJob WHERE createdAt >= ? OR updatedAt >= ?").all(from, from) as typeof rows; } catch { return; }
  const statuses = repairSettings().statuses;
  const booked = new Set((g.prepare("SELECT DISTINCT refId FROM InvMove WHERE refType = 'job'").all() as { refId: string }[]).map((r) => r.refId));
  rows = rows.filter((j) => j.createdAt >= from || isOpen(j.status, statuses) || booked.has(j.id));
  const list = items.list();
  const names = byName(list), tracked = new Map(list.map((i) => [i.id, i]));
  const match = lineMatcher("job", names, tracked);
  const low: LowHit[] = [];
  let cancelled: string[] = [];
  try { cancelled = repairSettings().statuses.filter((s) => s.kind === "cancelled").map((s) => s.id); } catch { cancelled = ["cancelled"]; }
  for (const j of rows) {
    const want = new Map<string, number>();
    if (!cancelled.includes(j.status)) {
      for (const p of JSON.parse(j.parts || "[]") as { kind: string; name: string; qty: number }[]) {
        if (p.kind === "service") continue;
        const it = match(j.id, String(p.name ?? ""));
        if (it) want.set(it.id, r3((want.get(it.id) ?? 0) + (Number(p.qty) || 0)));
      }
    }
    if (!want.size && !booked.has(j.id)) continue;
    let branchId: string | null = null;
    try { branchId = (g.prepare("SELECT branchId FROM Lead WHERE id = ?").get(j.leadId) as { branchId: string | null } | undefined)?.branchId ?? null; } catch { /* no branches */ }
    reconcile("job", j.id, want, locationFor(branchId), j.createdAt.slice(0, 10) < istToday() ? istToday() : j.createdAt.slice(0, 10), `Repair job #${j.number}`, tracked, low);
  }
  alertLow(low);
}

/** Post stock movements at cost to Accounts, newest first time only (movements never change; an undo is a new movement). */
export async function postStockToAccounts() {
  if (!enabledModules().includes("accounts") || !linkOn("accounts")) return;
  const { accounts, replaceSrc, acSettings } = await import("@/lib/accounts-db");
  const all = accounts.list();
  const stock = all.find((a) => a.sub === "stock"), cogs = all.find((a) => a.sub === "cogs");
  if (!stock || !cogs) return;
  const from = since("accounts");
  const start = acSettings().startDate || "";
  const marker = db.settings.get("inventory.postedUpTo") || "";
  const g = getDb();
  const rows = g.prepare(`SELECT m.groupId, m.number, m.date, m.kind, m.refType, m.qty, m.costRate, m.note, m.createdAt FROM InvMove m WHERE m.createdAt > ? AND m.date >= ? ORDER BY m.createdAt`).all(marker, from > start ? from : start) as
    { groupId: string; number: number; date: string; kind: string; refType: string | null; qty: number; costRate: number; note: string | null; createdAt: string }[];
  if (!rows.length) return;
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(r.groupId, [...(groups.get(r.groupId) ?? []), r]);
  let last = marker;
  for (const [gid, ls] of groups) {
    const h = ls[0];
    last = ls[ls.length - 1].createdAt > last ? ls[ls.length - 1].createdAt : last;
    if (h.kind === "transfer" || h.kind === "purchase" || (h.refType === "po")) continue;
    const value = Math.round(ls.reduce((s, r) => s + r.qty * r.costRate, 0));
    if (!value) continue;
    const counter = h.kind === "opening" ? accounts.sys("opening").id : cogs.id;
    const a = Math.abs(value);
    const lines = value > 0 ? [{ accountId: stock.id, debit: a }, { accountId: counter, credit: a }] : [{ accountId: counter, debit: a }, { accountId: stock.id, credit: a }];
    try {
      replaceSrc(`invmove:${gid}`, { date: h.date, kind: "stock", number: `#${h.number}`, refType: "stock", refId: gid, narration: `Stock: ${h.note ?? h.kind}` }, lines);
    } catch (e) { console.warn("[inventory] post to accounts", e); }
  }
  db.settings.set("inventory.postedUpTo", last);
}

let running = false;
export async function runInventoryLinks() {
  if (running || !enabledModules().includes("inventory")) return;
  running = true;
  try { syncInvoiceStock(); syncJobParts(); await postStockToAccounts(); } catch (e) { console.warn("[inventory] links", e); } finally { running = false; }
}
