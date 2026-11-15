/**
 * Move the books over from other software, the way accountants do it: opening balances as on the
 * switch-over date, customers and vendors, and their unpaid invoices and bills so they can still be
 * collected and paid here. Every import can be undone.
 */
import { createId } from "@paralleldrive/cuid2";
import { getDb, company as companies, settings } from "@/lib/db";
import { AC_TYPES, accounts, acDb, acSettings, bills, debitNature, isDate, lockError, replaceSrc, saveAcSettings, syncSales, unpostSrc, vendors, type AcType } from "@/lib/accounts-db";
import { createInvoice, getInvoice, removeInvoice } from "@/lib/invoice-db";
import { stateFromGstin, validGstin } from "@/lib/gst";
import { GST_STATES } from "@/lib/gst";
import { mapAccount, SOURCES, type SourceId } from "@/lib/migrate/sources";
import type { MData, MParty } from "@/lib/migrate/normalize";

export type Target = { to: "new"; type: AcType; sub: string } | { to: "account"; id: string } | { to: "customer" } | { to: "vendor" } | { to: "skip" };
export type PlanRow = { key: string; name: string; group: string; opening: number; guessed: boolean; target: Target; sysName?: string };

const k = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const money = (p: number) => `₹${(Math.abs(p) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dayBefore = (d: string) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };

function ensureTable() {
  acDb().exec(`CREATE TABLE IF NOT EXISTS AcImport (
    id TEXT PRIMARY KEY, source TEXT NOT NULL, startDate TEXT NOT NULL, summary TEXT NOT NULL, undo TEXT NOT NULL,
    createdBy TEXT, createdAt TEXT NOT NULL, undoneAt TEXT
  )`);
}

/** How each of their accounts lands in our chart (the person can change any of it before importing). */
export function plan(data: MData) {
  const ours = accounts.list(true);
  const byName = new Map(ours.map((a) => [k(a.name), a]));
  const rows: PlanRow[] = data.accounts.map((a) => {
    const m = mapAccount(a.name, a.group, a.chain);
    let target: Target;
    if (m.party) target = { to: m.party };
    else if (m.sys) { const s = accounts.sys(m.sys); target = { to: "account", id: s.id }; }
    else if (byName.get(k(a.name))) target = { to: "account", id: byName.get(k(a.name))!.id };
    else target = { to: "new", type: m.type, sub: m.sub };
    const hit = target.to === "account" ? ours.find((x) => x.id === (target as { id: string }).id) : undefined;
    return { key: k(a.name), name: a.name, group: a.group, opening: a.opening, guessed: m.guessed, target, sysName: hit?.name };
  });
  return { rows, checks: check(data, rows) };
}

/** Totals and anything worth a second look before importing. */
export function check(data: MData, rows: PlanRow[]) {
  let dr = 0, cr = 0;
  const add = (v: number) => { if (v > 0) dr += v; else cr -= v; };
  const ctl = controls(); ctl.delete(accounts.sys("opening").id); // their balancing figure lands in our offset by itself: count it
  for (const r of rows) if (r.target.to === "new" || (r.target.to === "account" && !ctl.has(r.target.id))) add(r.opening);
  const { customers, vendors: vends, short } = parties(data, rows);
  for (const p of customers) add(p.owed);
  for (const p of vends) add(-p.owed);
  const notes: string[] = [];
  for (const x of short) notes.push(x);
  if (dr !== cr) notes.push(`Debits (${money(dr)}) and credits (${money(cr)}) differ by ${money(dr - cr)}. The difference goes to Opening Balance Offset, where you can fix it later with a journal (Tally calls it "Difference in opening balances").`);
  const guessed = rows.filter((r) => r.guessed && r.target.to === "new").length;
  if (guessed) notes.push(`${guessed} account${guessed === 1 ? "" : "s"} had no group, so the type was guessed from the name. Check those marked "guessed".`);
  const g = acDb();
  const later = g.prepare("SELECT COUNT(*) n FROM AcJournal WHERE kind NOT IN ('opening') AND src NOT LIKE 'inv:%' AND src NOT LIKE 'invpay:%'").get() as { n: number };
  if (later.n) notes.push(`These books already have ${later.n} entries. The import adds opening balances to them; it doesn't remove anything.`);
  return {
    debit: dr, credit: cr, difference: dr - cr, notes,
    customers: customers.length, vendors: vends.length,
    invoices: customers.reduce((s, p) => s + p.docs.length + (p.extra > 0 ? 1 : 0), 0), bills: vends.reduce((s, p) => s + p.docs.length + (p.extra > 0 ? 1 : 0), 0),
    receivable: customers.reduce((s, p) => s + Math.max(0, p.owed), 0), payable: vends.reduce((s, p) => s + Math.max(0, p.owed), 0),
  };
}

/** Our receivables, payables and opening-offset accounts: their totals come from the parties, not a lump. */
function controls() { return new Set(["ar", "ap", "opening"].map((x) => accounts.sys(x).id)); }

const UNASSIGNED = { customer: "Opening receivables (unassigned)", vendor: "Opening payables (unassigned)" };

/**
 * Customers and vendors with what they owe: their unpaid documents, plus any balance not covered by one.
 * A receivables/payables total in their trial balance that the parties don't add up to is kept on an
 * "unassigned" party, so the books still balance and it's easy to spot and split later.
 */
function parties(data: MData, rows: PlanRow[]) {
  const list = new Map<string, MParty>();
  for (const p of data.parties) list.set(`${p.kind}:${k(p.name)}`, p);
  // Accounts the person moved to customers/vendors
  for (const r of rows) if (r.target.to === "customer" || r.target.to === "vendor") {
    const kind = r.target.to, key = `${kind}:${r.key}`;
    const bal = kind === "customer" ? r.opening : -r.opening;
    const cur = list.get(key);
    if (cur) { if (cur.balance === null) cur.balance = bal; }
    else list.set(key, { kind, name: r.name, gstin: "", pan: "", email: "", phone: "", address: "", city: "", state: "", pincode: "", balance: bal });
  }
  // Unpaid documents for parties not listed anywhere else
  for (const d of data.docs) {
    const kind = d.kind === "invoice" ? "customer" : "vendor", key = `${kind}:${k(d.party)}`;
    if (!list.has(key)) list.set(key, { kind, name: d.party, gstin: "", pan: "", email: "", phone: "", address: "", city: "", state: "", pincode: "", balance: null });
  }
  type P = MParty & { docs: MData["docs"]; owed: number; extra: number };
  const out = { customers: [] as P[], vendors: [] as P[], short: [] as string[] };
  for (const p of list.values()) {
    const docs = data.docs.filter((d) => d.kind === (p.kind === "customer" ? "invoice" : "bill") && k(d.party) === k(p.name));
    const docSum = docs.reduce((s, d) => s + d.balance, 0);
    const owed = p.balance ?? docSum;
    (p.kind === "customer" ? out.customers : out.vendors).push({ ...p, docs, owed, extra: owed - docSum });
  }
  const ar = accounts.sys("ar").id, ap = accounts.sys("ap").id;
  for (const [kind, acc, sign] of [["customer", ar, 1], ["vendor", ap, -1]] as const) {
    const lump = rows.filter((r) => r.target.to === "account" && r.target.id === acc).reduce((s, r) => s + sign * r.opening, 0);
    if (!lump) continue;
    const listed = (kind === "customer" ? out.customers : out.vendors).reduce((s, p) => s + p.owed, 0);
    const word = kind === "customer" ? "Receivables" : "Payables";
    if (lump > listed) {
      const name = UNASSIGNED[kind];
      (kind === "customer" ? out.customers : out.vendors).push({ kind, name, gstin: "", pan: "", email: "", phone: "", address: "", city: "", state: "", pincode: "", balance: lump - listed, docs: [], owed: lump - listed, extra: lump - listed });
      out.short.push(`${word} in the trial balance are ${money(lump)} but the ${kind}s add up to ${money(listed)}. The ${money(lump - listed)} not split by ${kind} goes on "${name}"; add the ${kind} list or unpaid ${kind === "customer" ? "invoices" : "bills"} file to split it.`);
    } else if (lump < listed) out.short.push(`${word} in the trial balance are ${money(lump)} but the ${kind}s add up to ${money(listed)}. The ${kind}s' own balances are used.`);
  }
  return out;
}

export type ImportResult = { id: string; summary: Record<string, number | string> };

/** Do the import. */
export function apply(input: { data: MData; rows: PlanRow[]; startDate: string; source: SourceId }, userId: string): ImportResult | { error: string } {
  ensureTable();
  const { data, rows, startDate, source } = input;
  if (!isDate(startDate)) return { error: "Choose the switch-over date" };
  const locked = lockError(dayBefore(startDate), startDate);
  if (locked) return { error: locked };
  for (const r of rows) {
    if (r.target.to === "new") {
      const t = AC_TYPES.find((x) => x.id === (r.target as { type: string }).type);
      if (!t || !t.subs.some((s) => s.id === (r.target as { sub: string }).sub)) return { error: `Choose a type for ${r.name}` };
    }
    if (r.target.to === "account" && !accounts.get(r.target.id)) return { error: `The account chosen for ${r.name} no longer exists` };
  }
  const label = SOURCES.find((s) => s.id === source)?.label ?? "other software";
  const undo = { startDate: acSettings().startDate, created: { accounts: [] as string[], companies: [] as string[], vendors: [] as string[], invoices: [] as string[], bills: [] as string[] }, openings: {} as Record<string, number>, srcs: [] as string[] };
  const g = acDb(), db = getDb();
  const sellerState = settings.get("inv.state") || stateFromGstin(settings.get("inv.gstin") ?? "") || null;
  const id = createId();
  const sum = { accounts: 0, newAccounts: 0, customers: 0, newCustomers: 0, vendors: 0, newVendors: 0, invoices: 0, bills: 0, receivable: 0, payable: 0 };

  try {
    g.transaction(() => {
      if (startDate !== undo.startDate) { const e = saveAcSettings({ startDate }); if (e) throw new Error(e); }

      // 1. Accounts and their opening balances
      const add = new Map<string, number>(); // account id → opening to set
      for (const r of rows) {
        if (r.target.to === "skip" || r.target.to === "customer" || r.target.to === "vendor") continue;
        let accId: string;
        if (r.target.to === "new") {
          const hit = accounts.list(true).find((a) => k(a.name) === r.key);
          if (hit) accId = hit.id;
          else {
            const c = accounts.clean({ name: r.name.slice(0, 120), type: r.target.type, sub: r.target.sub, openingBalance: 0, description: r.group ? `Imported from ${label} (${r.group})` : `Imported from ${label}` });
            if ("error" in c) throw new Error(`${r.name}: ${c.error}`);
            accId = accounts.create(c.v).id;
            undo.created.accounts.push(accId);
            sum.newAccounts++;
          }
        } else accId = r.target.id;
        add.set(accId, (add.get(accId) ?? 0) + r.opening);
        sum.accounts++;
      }
      const sysAr = accounts.sys("ar").id, sysAp = accounts.sys("ap").id, offset = accounts.sys("opening").id;
      for (const [accId, opening] of add) {
        const a = accounts.get(accId)!;
        // Receivables/payables are carried by each customer's and vendor's own balance, not one lump
        if (accId === sysAr || accId === sysAp || accId === offset) continue;
        if (!(accId in undo.openings) && !undo.created.accounts.includes(accId)) undo.openings[accId] = a.openingBalance;
        accounts.update(accId, { code: a.code, name: a.name, type: a.type, sub: a.sub, description: a.description, bankName: a.bankName, accountNo: a.accountNo, ifsc: a.ifsc, openingBalance: opening });
      }
      // Invoice payments land in their main bank, if none was chosen yet
      const firstBank = [...add.keys()].map((x) => accounts.get(x)!).find((a) => a.sub === "bank");
      if (firstBank && !acSettings().depositAccountId) saveAcSettings({ depositAccountId: firstBank.id });

      // 2. Customers and vendors, with what they owe
      const ps = parties(data, rows);
      const usedNos = new Set((db.prepare("SELECT number FROM Invoice WHERE type = 'invoice'").all() as { number: string }[]).map((r) => r.number));
      let obSeq = 1;
      const obNumber = () => { let n: string; do { n = `OB-${String(obSeq++).padStart(4, "0")}`; } while (usedNos.has(n)); usedNos.add(n); return n; };
      const ourNumber = (n: string) => { let x = n.trim().slice(0, 40) || obNumber(); if (usedNos.has(x)) { let i = 2; while (usedNos.has(`${x}-${i}`)) i++; x = `${x}-${i}`; } usedNos.add(x); return x; };
      const asOf = dayBefore(startDate);

      for (const p of ps.customers) {
        const gstin = validGstin(p.gstin) ? p.gstin : "";
        const byGstin = gstin ? db.prepare("SELECT id FROM Company WHERE UPPER(gstin) = ?").get(gstin) as { id: string } | undefined : undefined;
        const made = byGstin ? { company: { id: byGstin.id }, existing: true } : companies.create({ name: p.name.slice(0, 200), email: p.email || null, phone: p.phone || null, labels: ["Customer"], notes: `Imported from ${label}` });
        const cid = made.company.id;
        if (!made.existing) { undo.created.companies.push(cid); sum.newCustomers++; }
        const st = GST_STATES.find((s) => s.name.toLowerCase() === p.state.toLowerCase())?.code || stateFromGstin(gstin) || null;
        const cur = companies.findById(cid);
        companies.setBilling(cid, {
          billingName: cur?.billingName ?? p.name, gstin: cur?.gstin || gstin || null, pan: cur?.pan || (gstin ? gstin.slice(2, 12) : p.pan) || null,
          billingAddress: cur?.billingAddress || p.address || null, billingCity: cur?.billingCity || p.city || null, billingState: cur?.billingState || st, billingPincode: cur?.billingPincode || p.pincode || null,
        });
        sum.customers++;
        const docs = [...p.docs.map((d) => ({ number: ourNumber(d.number), date: d.date && d.date < startDate ? d.date : asOf, due: d.dueDate || null, amount: d.balance, theirs: d.number })),
          ...(p.extra > 0 ? [{ number: obNumber(), date: asOf, due: asOf, amount: p.extra, theirs: "" }] : [])];
        for (const d of docs) {
          const inv = createInvoice({
            type: "invoice", companyId: cid, customerName: p.name.slice(0, 200), customerGstin: gstin || null, customerAddress: [p.address, p.city, p.state, p.pincode].filter(Boolean).join(", ") || null,
            customerEmail: p.email || null, customerPhone: p.phone || null, placeOfSupply: st || sellerState, issueDate: d.date, dueDate: d.due && d.due >= d.date ? d.due : d.date,
            notes: `Balance carried over from ${label}${d.theirs ? ` (their invoice ${d.theirs})` : ""}.`,
            items: [{ description: d.theirs ? `Opening balance · invoice ${d.theirs}` : "Opening balance", qty: 1, rate: d.amount, gstRate: 0, hsn: null, unit: null, discountPct: 0 }],
          }, userId, { status: "sent", number: d.number, opening: true });
          undo.created.invoices.push(inv.id);
          sum.invoices++; sum.receivable += d.amount;
        }
        if (p.extra < 0) { // they paid in advance: we owe them
          const src = `mig:${id}:c:${cid}`;
          replaceSrc(src, { date: startDate, kind: "opening", narration: `Opening advance from ${p.name}`, refType: "import", refId: id }, [
            { accountId: offset, debit: -p.extra }, { accountId: sysAr, credit: -p.extra, partyType: "customer", partyId: cid, partyName: p.name },
          ]);
          undo.srcs.push(src);
        }
      }

      for (const p of ps.vendors) {
        const gstin = validGstin(p.gstin) ? p.gstin : "";
        let v = (gstin ? vendors.list().find((x) => x.gstin === gstin) : undefined) ?? vendors.findByName(p.name);
        if (!v) {
          const c = vendors.clean({ name: p.name.slice(0, 160), gstin: gstin || null, pan: !gstin && /^[A-Z]{5}\d{4}[A-Z]$/.test(p.pan) ? p.pan : undefined, email: p.email || null, phone: p.phone || null,
            address: [p.address, p.city, p.state, p.pincode].filter(Boolean).join(", ") || null });
          if ("error" in c) throw new Error(`${p.name}: ${c.error}`);
          v = vendors.create(c.v);
          undo.created.vendors.push(v.id); sum.newVendors++;
        }
        sum.vendors++;
        const docs = [...p.docs.map((d) => ({ no: d.number, date: d.date && d.date < startDate ? d.date : asOf, due: d.dueDate || null, amount: d.balance })),
          ...(p.extra > 0 ? [{ no: "Opening balance", date: asOf, due: asOf, amount: p.extra }] : [])];
        for (const d of docs) {
          const b = bills.create({
            kind: "bill", vendorId: v.id, vendorName: v.name, vendorGstin: v.gstin, billNo: d.no.slice(0, 60), date: d.date, dueDate: d.due && d.due >= d.date ? d.due : d.date,
            placeOfSupply: null, items: [{ description: `Opening balance · ${d.no}`, accountId: offset, amount: d.amount, gstRate: 0 }], claimItc: false,
            tdsSection: null, tdsRate: 0, paidFromAccountId: null, notes: `Balance carried over from ${label}.`,
          }, userId);
          undo.created.bills.push(b.id);
          sum.bills++; sum.payable += d.amount;
        }
        if (p.extra < 0) { // we paid them in advance
          const src = `mig:${id}:v:${v.id}`;
          replaceSrc(src, { date: startDate, kind: "opening", narration: `Opening advance to ${p.name}`, refType: "import", refId: id }, [
            { accountId: sysAp, debit: -p.extra, partyType: "vendor", partyId: v.id, partyName: p.name }, { accountId: offset, credit: -p.extra },
          ]);
          undo.srcs.push(src);
        }
      }

      g.prepare("INSERT INTO AcImport (id, source, startDate, summary, undo, createdBy, createdAt) VALUES (?,?,?,?,?,?,?)")
        .run(id, source, startDate, JSON.stringify(sum), JSON.stringify(undo), userId, new Date().toISOString());
    })();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The import failed. Nothing was changed." };
  }
  syncSales(true);
  return { id, summary: sum };
}

export function history() {
  ensureTable();
  return (acDb().prepare("SELECT id, source, startDate, summary, createdAt, undoneAt FROM AcImport ORDER BY createdAt DESC LIMIT 20").all() as { id: string; source: string; startDate: string; summary: string; createdAt: string; undoneAt: string | null }[])
    .map((r) => ({ ...r, summary: JSON.parse(r.summary) as Record<string, number>, label: SOURCES.find((s) => s.id === r.source)?.label ?? r.source }));
}

/** Take an import back out: what it created goes, opening balances go back to what they were. */
export function undoImport(id: string): string | null {
  ensureTable();
  const g = acDb();
  const row = g.prepare("SELECT * FROM AcImport WHERE id = ?").get(id) as { undo: string; undoneAt: string | null } | undefined;
  if (!row) return "Import not found";
  if (row.undoneAt) return "This import was already undone";
  const u = JSON.parse(row.undo) as { startDate: string; created: { accounts: string[]; companies: string[]; vendors: string[]; invoices: string[]; bills: string[] }; openings: Record<string, number>; srcs: string[] };
  const paidInv = u.created.invoices.filter((i) => (getInvoice(i)?.payments.length ?? 0) > 0).length;
  const paidBills = u.created.bills.filter((b) => (bills.get(b)?.payments.length ?? 0) > 0).length;
  if (paidInv || paidBills) return `Payments were recorded since the import against ${paidInv ? `${paidInv} imported invoice${paidInv === 1 ? "" : "s"}` : ""}${paidInv && paidBills ? " and " : ""}${paidBills ? `${paidBills} imported bill${paidBills === 1 ? "" : "s"}` : ""}. Remove those payments first.`;
  const locked = lockError(u.startDate);
  if (locked) return locked;
  const db = getDb();
  g.transaction(() => {
    for (const i of u.created.invoices) removeInvoice(i);
    for (const b of u.created.bills) bills.remove(b);
    for (const s of u.srcs) unpostSrc(s);
    for (const v of u.created.vendors) vendors.remove(v);
    for (const c of u.created.companies) {
      const used = db.prepare("SELECT 1 FROM Invoice WHERE companyId = ? UNION SELECT 1 FROM Contact WHERE companyId = ? LIMIT 1").get(c, c);
      if (!used) db.prepare("DELETE FROM Company WHERE id = ?").run(c);
    }
    for (const [accId, prev] of Object.entries(u.openings)) {
      const a = accounts.get(accId);
      if (a) accounts.update(accId, { code: a.code, name: a.name, type: a.type, sub: a.sub, description: a.description, bankName: a.bankName, accountNo: a.accountNo, ifsc: a.ifsc, openingBalance: prev });
    }
    for (const accId of u.created.accounts) {
      if (acSettings().depositAccountId === accId) saveAcSettings({ depositAccountId: "" });
      if (accounts.used(accId)) { const a = accounts.get(accId)!; accounts.update(accId, { ...a, openingBalance: 0 }); accounts.setArchived(accId, true); }
      else accounts.remove(accId);
    }
    if (u.startDate && u.startDate !== acSettings().startDate) saveAcSettings({ startDate: u.startDate });
    g.prepare("UPDATE AcImport SET undoneAt = ? WHERE id = ?").run(new Date().toISOString(), id);
  })();
  syncSales(true);
  return null;
}

export const natural = (t: AcType) => (debitNature(t) ? "Dr" : "Cr");
