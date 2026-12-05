/** Private Label Plant pack: live dashboard, alerts and reports. Every number comes from the stock ledger and the entries. */
import { getDb } from "@/lib/db";
import { items, listMoves } from "@/lib/inventory-db";
import { brands, dispatches, grns, istToday, materialOwner, materials, orders, plantSettings, plants, products, r3, reserved, runs, sameParty, extraWasteOf, type Order, type Run } from "./db";

const inScope = (scope: string[], loc: string) => !scope.length || scope.includes(loc);
const daysAgo = (n: number) => new Date(Date.parse(istToday()) - n * 864e5).toISOString().slice(0, 10);

/** Weighted wastage: Σ waste ÷ Σ (used + waste), per material */
export function wastage(rs: Run[]) {
  const s = rs.reduce((a, r) => ({ filled: a.filled + r.filled, boxes: a.boxes + r.boxes, sw: a.sw + r.sleeveWaste, cw: a.cw + r.capWaste, bw: a.bw + r.boxWaste }), { filled: 0, boxes: 0, sw: 0, cw: 0, bw: 0 });
  const pct = (w: number, u: number) => (u + w ? Math.round((w / (u + w)) * 10000) / 100 : 0);
  return { ...s, sleevePct: pct(s.sw, s.filled), capPct: pct(s.cw, s.filled), boxPct: pct(s.bw, s.boxes) };
}

export type Badge = "negative" | "out" | "deficit" | "low" | "ok";

export function dashboard(scope: string[], plant: string | null, from: string, to: string, showZero = false) {
  const ps = plants.list().filter((p) => inScope(scope, p.id) && (!plant || p.id === plant));
  const ids = ps.map((p) => p.id);
  const rs = runs.list({ status: "approved", from, to }).filter((r) => ids.includes(r.locationId));
  const w = wastage(rs);
  const ds = dispatches.list({ from, to }).filter((x) => ids.includes(x.locationId) && x.status === "done");
  const open = orders.list({ status: "open" }).filter((o) => ids.includes(o.locationId) && o.status !== "draft");
  const res = reserved();
  // Use per day over the last 30 days (production only), for days of cover
  const since = daysAgo(30);
  const use = new Map<string, number>();
  for (const r of getDb().prepare("SELECT itemId, locationId, -sum(qty) q FROM InvMove WHERE refType = 'btlrun' AND qty < 0 AND date >= ? GROUP BY itemId, locationId").all(since) as { itemId: string; locationId: string; q: number }[]) use.set(`${r.locationId}|${r.itemId}`, r.q / 30);
  const openNeedsItem = new Set([...res.keys()].map((k) => k.split("|")[1]));
  const mats = materials.list();
  // The stock page also lists materials that ran out (they once had stock at that plant)
  const everMoved = new Set(showZero ? (getDb().prepare("SELECT DISTINCT locationId || '|' || itemId k FROM InvMove").all() as { k: string }[]).map((r) => r.k) : []);
  const blocks: Record<string, { itemId: string; name: string; plantId: string; plant: string; balance: number; reserved: number; free: number; cover: number | null; badge: Badge; reorder: number; clientSupplied: boolean }[]> = { sleeve: [], cap: [], box: [], other: [] };
  for (const m of mats) {
    const it = items.get(m.itemId);
    if (!it) continue;
    for (const p of ps) {
      const bal = it.byLocation[p.id] ?? 0, rv = r3(res.get(`${p.id}|${m.itemId}`) ?? 0), free = r3(bal - rv);
      if (!bal && !rv && !it.reorderLevel && !(showZero && everMoved.has(`${p.id}|${m.itemId}`))) continue;
      const perDay = use.get(`${p.id}|${m.itemId}`) ?? 0;
      const badge: Badge = bal < 0 ? "negative" : bal === 0 && openNeedsItem.has(m.itemId) ? "out" : free < 0 ? "deficit" : it.reorderLevel > 0 && free < it.reorderLevel ? "low" : "ok";
      blocks[m.kind].push({ itemId: m.itemId, name: m.name, plantId: p.id, plant: p.name, balance: bal, reserved: rv, free, cover: perDay > 0 ? Math.floor(Math.max(0, free) / perDay) : null, badge, reorder: it.reorderLevel, clientSupplied: m.clientSupplied });
    }
  }
  const fg: { productId: string; itemId: string; name: string; plantId: string; plant: string; boxes: number; loose: number; bottles: number; perBox: number }[] = [];
  for (const pr of products.list()) {
    const it = items.get(pr.itemId);
    for (const p of ps) {
      const boxes = it?.byLocation[p.id] ?? 0;
      const loose = (getDb().prepare("SELECT looseLeft FROM BtlRun WHERE productId = ? AND locationId = ? AND status = 'approved' ORDER BY date DESC, number DESC LIMIT 1").get(pr.id, p.id) as { looseLeft: number } | undefined)?.looseLeft ?? 0;
      if (boxes || loose) fg.push({ productId: pr.id, itemId: pr.itemId, name: pr.name, plantId: p.id, plant: p.name, boxes, loose, bottles: boxes * pr.perBox + loose, perBox: pr.perBox });
    }
  }
  const tracker = open.map((o) => trackerRow(o));
  return {
    plants: ps, from, to, terms: plantSettings().terms,
    kpi: { filled: w.filled, boxes: w.boxes, sleevePct: w.sleevePct, capPct: w.capPct, boxPct: w.boxPct, fgBoxes: fg.reduce((s, x) => s + x.boxes, 0), dispatched: ds.reduce((s, x) => s + x.boxes, 0),
      replaced: ds.reduce((s, x) => s + x.damaged, 0), openOrders: open.length, pendingBottles: tracker.reduce((s, t) => s + t.pendingBottles, 0) },
    blocks, fg, tracker,
    pending: runs.list({ status: "pending" }).filter((r) => ids.includes(r.locationId)).length,
  };
}

export function trackerRow(o: Order) {
  const pr = orders.progress(o);
  const p = products.get(o.productId);
  return { id: o.id, ref: o.ref, party: o.party, product: p?.name ?? "", status: o.status, requiredDate: o.requiredDate, bottles: o.bottles, orderedBoxes: pr.orderedBoxes, packed: pr.packed, dispatched: pr.dispatched,
    pendingBottles: Math.max(0, o.bottles - pr.dispatched * pr.perBox), late: !!o.requiredDate && o.requiredDate < istToday() && pr.dispatched < pr.orderedBoxes };
}

/** Per material and plant for a period: opening + received − used − wasted ± adjusted = closing */
export function reconciliation(scope: string[], plant: string | null, from: string, to: string, only?: (m: ReturnType<typeof materials.list>[number]) => boolean) {
  const ps = plants.list().filter((p) => inScope(scope, p.id) && (!plant || p.id === plant));
  const g = getDb();
  const out: { itemId: string; name: string; kind: string; plant: string; opening: number; received: number; used: number; wasted: number; adjusted: number; closing: number }[] = [];
  const rs = runs.list({ status: "approved", from, to });
  const prodById = new Map(products.list().map((x) => [x.id, x]));
  // Each plant's approved runs with their product, worked out once (not per material)
  const runsAt = new Map(ps.map((p) => [p.id, rs.filter((r) => r.locationId === p.id).map((r) => ({ r, pr: prodById.get(r.productId), xw: extraWasteOf(r) })).filter((x) => x.pr)]));
  for (const m of materials.list().filter((x) => !only || only(x))) {
    for (const p of ps) {
      const sumQ = (sql: string, ...a: unknown[]) => (g.prepare(`SELECT COALESCE(sum(qty),0) q FROM InvMove WHERE itemId = ? AND locationId = ? ${sql}`).get(m.itemId, p.id, ...a) as { q: number }).q;
      const opening = sumQ("AND date < ?", from);
      const received = sumQ("AND date >= ? AND date <= ? AND qty > 0 AND (kind IN ('in','purchase','opening')) AND (refType IS NULL OR refType IN ('btlgrn','po'))", from, to);
      const prodMoves = -sumQ("AND date >= ? AND date <= ? AND refType = 'btlrun'", from, to);
      const wasted = r3(runsAt.get(p.id)!.reduce((s, { r, pr, xw }) => s + (pr!.sleeveItemId === m.itemId ? r.sleeveWaste : 0) + (pr!.capItemId === m.itemId ? r.capWaste : 0) + (pr!.boxItemId === m.itemId ? r.boxWaste : 0) + (xw[m.itemId] ?? 0), 0));
      const closing = sumQ("AND date <= ?", to);
      const used = r3(prodMoves - wasted);
      const adjusted = r3(closing - opening - received + prodMoves);
      if (!opening && !received && !prodMoves && !closing) continue;
      out.push({ itemId: m.itemId, name: m.name, kind: m.kind, plant: p.name, opening: r3(opening), received: r3(received), used, wasted, adjusted, closing: r3(closing) });
    }
  }
  return out;
}

/** Wastage by brand and material (weighted) */
export function wastageReport(scope: string[], plant: string | null, from: string, to: string) {
  const rs = runs.list({ status: "approved", from, to }).filter((r) => inScope(scope, r.locationId) && (!plant || r.locationId === plant));
  const by = new Map<string, Run[]>();
  for (const r of rs) { const b = brands.get(products.get(r.productId)?.brandId ?? "")?.name ?? "?"; by.set(b, [...(by.get(b) ?? []), r]); }
  return { total: wastage(rs), brands: [...by.entries()].map(([brand, xs]) => ({ brand, runs: xs.length, ...wastage(xs) })).sort((a, b) => b.sleevePct - a.sleevePct) };
}

/** One finished batch: the run that made it, the material lots that went in, and where it went */
export function traceBatch(batchNo: string) {
  const run = getDb().prepare("SELECT * FROM BtlRun WHERE batchNo = ? COLLATE NOCASE").get(batchNo.trim()) as Run | undefined;
  if (!run) return null;
  const p = products.get(run.productId);
  const moves = listMoves({ refType: "btlrun", refId: run.id, limit: 200 });
  const fgBatchId = moves.find((m) => m.qty > 0)?.batchId;
  const out = fgBatchId ? (getDb().prepare("SELECT m.date, m.qty, m.note, m.refType, m.refId FROM InvMove m WHERE m.batchId = ? AND m.qty < 0 AND m.kind != 'reversal' AND m.reversedBy IS NULL ORDER BY m.date").all(fgBatchId) as { date: string; qty: number; note: string | null; refType: string | null; refId: string | null }[]) : [];
  return {
    run: { ...run, product: p?.name ?? "" },
    materials: moves.filter((m) => m.qty < 0).map((m) => ({ name: m.itemName, qty: -m.qty, lot: m.batchNo })),
    lots: moves.filter((m) => m.qty < 0 && m.batchNo).map((m) => ({ name: m.itemName, lot: m.batchNo!, grn: grns.list().find((x) => x.lines.some((l) => l.itemId === m.itemId && l.lot === m.batchNo))?.ref ?? null })),
    shipped: out.map((x) => ({ date: x.date, boxes: -x.qty, note: x.note, dispatchId: x.refType === "btldisp" ? x.refId : null })),
  };
}

/** Client-supplied material held for each client: received from them, used, wasted, balance (it's their stock, not ours) */
export function clientStatement(scope: string[], plant: string | null, from: string, to: string, party?: string | null) {
  const owner = new Map(materials.list().filter((m) => m.clientSupplied).map((m) => [m.itemId, materialOwner(m)]));
  return reconciliation(scope, plant, from, to, (m) => owner.has(m.itemId) && (!party || sameParty(owner.get(m.itemId), party)))
    .map((r) => ({ party: owner.get(r.itemId) ?? "", ...r })).sort((a, b) => a.party.localeCompare(b.party) || a.name.localeCompare(b.name));
}

const SOURCE: Record<string, string> = { btlgrn: "Goods inward", btlrun: "Production", btldisp: "Dispatch" };
/** The Plant stock page: raw material, finished goods by batch, loose bottles and every stock movement */
export function stockView(scope: string[], plant: string | null, from: string, to: string, itemId: string | null) {
  const d = dashboard(scope, plant, from, to, true);
  const ids = d.plants.map((p) => p.id);
  const fgItems = new Map(products.list().map((p) => [p.itemId, p]));
  const g = getDb();
  const batches = (fgItems.size ? g.prepare(`SELECT b.itemId, b.batchNo, s.locationId, s.qty FROM InvBatchStock s JOIN InvBatch b ON b.id = s.batchId WHERE s.qty > 0 AND b.itemId IN (${[...fgItems.keys()].map(() => "?").join(",")})`).all(...fgItems.keys()) as { itemId: string; batchNo: string; locationId: string; qty: number }[] : [])
    .filter((b) => ids.includes(b.locationId))
    .map((b) => { const pr = fgItems.get(b.itemId)!; const run = g.prepare("SELECT date, number FROM BtlRun WHERE batchNo = ? LIMIT 1").get(b.batchNo) as { date: string; number: number } | undefined;
      return { productId: pr.id, name: pr.name, plantId: b.locationId, plant: d.plants.find((p) => p.id === b.locationId)?.name ?? "", batchNo: b.batchNo, made: run?.date ?? null, run: run?.number ?? null, boxes: b.qty, bottles: b.qty * pr.perBox }; })
    .sort((a, b) => a.name.localeCompare(b.name) || (a.made ?? "").localeCompare(b.made ?? ""));
  const loose = d.fg.filter((x) => x.loose).map((x) => { const r = g.prepare("SELECT date, number FROM BtlRun WHERE productId = ? AND locationId = ? AND status = 'approved' ORDER BY date DESC, number DESC LIMIT 1").get(x.productId, x.plantId) as { date: string; number: number } | undefined;
    return { productId: x.productId, name: x.name, plant: x.plant, loose: x.loose, perBox: x.perBox, lastRun: r?.number ?? null, lastDate: r?.date ?? null }; });
  const packItems = new Set([...materials.list().map((m) => m.itemId), ...fgItems.keys()]);
  const moves = listMoves({ itemId: itemId || undefined, locationId: plant || undefined, from, to, limit: 5000 })
    .filter((m) => packItems.has(m.itemId) && ids.includes(m.locationId))
    .map((m) => ({ id: m.id, date: m.date, plant: m.locationName, itemId: m.itemId, item: m.itemName, source: m.refType && SOURCE[m.refType] ? SOURCE[m.refType] : m.kind === "opening" ? "Opening stock" : "Adjustment", note: m.note, batchNo: m.batchNo, qty: m.qty, balance: m.balance, by: m.userName, reversed: !!m.reversedBy }));
  const items = [...materials.list().map((m) => ({ id: m.itemId, name: m.name })), ...products.list().map((p) => ({ id: p.itemId, name: p.name }))];
  return { plants: d.plants, terms: d.terms, blocks: d.blocks, fg: d.fg, batches, loose, moves, items };
}
