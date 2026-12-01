/**
 * DBS Easy Accounts: reports read straight from the journal lines.
 * Signs: an account's balance is debit minus credit; reports flip it for credit-nature accounts so
 * every figure shows as a positive "normal" amount.
 */
import { accounts, acDb, acToday, debitNature, fyRange, type Account, type AcType, type LineIn, journals } from "@/lib/accounts-db";

type Bal = { accountId: string; debit: number; credit: number };
export type ReportRow = { id: string; code: string; name: string; type: AcType; sub: string; sysKey: string | null; amount: number };

/** Debit and credit totals per account for journals dated in [from, to] (either end optional). */
function totals(from?: string, to?: string): Map<string, Bal> {
  const where: string[] = [], args: string[] = [];
  if (from) { where.push("j.date >= ?"); args.push(from); }
  if (to) { where.push("j.date <= ?"); args.push(to); }
  const rows = acDb().prepare(`SELECT l.accountId, SUM(l.debit) debit, SUM(l.credit) credit FROM AcLine l JOIN AcJournal j ON j.id = l.journalId
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""} GROUP BY l.accountId`).all(...args) as Bal[];
  return new Map(rows.map((r) => [r.accountId, r]));
}
const natural = (a: Account, b?: Bal) => { const d = (b?.debit ?? 0) - (b?.credit ?? 0); return debitNature(a.type) ? d : -d; };
const row = (a: Account, amount: number): ReportRow => ({ id: a.id, code: a.code, name: a.name, type: a.type, sub: a.sub, sysKey: a.sysKey, amount });

export function trialBalance(asOf: string) {
  const t = totals(undefined, asOf);
  const rows = accounts.list(true).map((a) => {
    const b = t.get(a.id), d = (b?.debit ?? 0) - (b?.credit ?? 0);
    return { id: a.id, code: a.code, name: a.name, type: a.type, debit: d > 0 ? d : 0, credit: d < 0 ? -d : 0 };
  }).filter((r) => r.debit || r.credit);
  return { asOf, rows, debit: rows.reduce((s, r) => s + r.debit, 0), credit: rows.reduce((s, r) => s + r.credit, 0) };
}

export function profitAndLoss(from: string, to: string) {
  const t = totals(from, to);
  const list = accounts.list(true);
  const pick = (type: AcType, sub?: string) => list.filter((a) => a.type === type && (!sub || a.sub === sub)).map((a) => row(a, natural(a, t.get(a.id)))).filter((r) => r.amount);
  const sales = pick("income", "sales"), otherIncome = pick("income", "other");
  const cogs = pick("expense", "cogs"), expenses = pick("expense", "expense"), otherExpenses = pick("expense", "other");
  const sum = (r: ReportRow[]) => r.reduce((s, x) => s + x.amount, 0);
  const grossProfit = sum(sales) - sum(cogs);
  const operatingProfit = grossProfit - sum(expenses);
  const netProfit = operatingProfit + sum(otherIncome) - sum(otherExpenses);
  return { from, to, sales, cogs, grossProfit, expenses, operatingProfit, otherIncome, otherExpenses, netProfit,
    totalIncome: sum(sales) + sum(otherIncome), totalExpenses: sum(cogs) + sum(expenses) + sum(otherExpenses) };
}

/** Profit up to and including a date (income minus expenses, all time). */
function profitThrough(to: string, from?: string): number {
  const t = totals(from, to);
  let p = 0;
  for (const a of accounts.list(true)) if (a.type === "income" || a.type === "expense") p += (a.type === "income" ? 1 : -1) * natural(a, t.get(a.id));
  return p;
}

export function balanceSheet(asOf: string) {
  const t = totals(undefined, asOf);
  const list = accounts.list(true);
  const group = (type: AcType) => list.filter((a) => a.type === type).map((a) => row(a, natural(a, t.get(a.id)))).filter((r) => r.amount);
  const assets = group("asset"), liabilities = group("liability"), equity = group("equity");
  const [fyStart] = fyRange(asOf);
  const currentProfit = profitThrough(asOf, fyStart);
  const earlier = (() => { const d = new Date(Date.parse(fyStart + "T00:00:00Z") - 864e5).toISOString().slice(0, 10); return profitThrough(d); })();
  const sum = (r: ReportRow[]) => r.reduce((s, x) => s + x.amount, 0);
  const totalAssets = sum(assets), totalLiabilities = sum(liabilities), totalEquity = sum(equity) + currentProfit + earlier;
  return { asOf, assets, liabilities, equity, retainedEarnings: earlier, currentProfit, totalAssets, totalLiabilities, totalEquity,
    balanced: totalAssets === totalLiabilities + totalEquity };
}

/** Most lines a ledger lists at once (totals and closing still cover the whole period). */
export const LEDGER_ROWS = 5000;
/** Statement of one account: opening balance, each line with a running balance, closing balance. */
export function ledger(accountId: string, from: string, to: string, party?: string) {
  const a = accounts.get(accountId);
  if (!a) return null;
  const g = acDb();
  const pf = party ? "AND l.partyName = ?" : "";
  const pa = party ? [party] : [];
  const open = (g.prepare(`SELECT COALESCE(SUM(l.debit - l.credit),0) b FROM AcLine l JOIN AcJournal j ON j.id = l.journalId WHERE l.accountId = ? AND j.date < ? ${pf}`)
    .get(accountId, from, ...pa) as { b: number }).b;
  const sums = g.prepare(`SELECT COUNT(*) n, COALESCE(SUM(l.debit),0) d, COALESCE(SUM(l.credit),0) c FROM AcLine l JOIN AcJournal j ON j.id = l.journalId
    WHERE l.accountId = ? AND j.date >= ? AND j.date <= ? ${pf}`).get(accountId, from, to, ...pa) as { n: number; d: number; c: number };
  const lines = g.prepare(`SELECT l.id, l.debit, l.credit, l.partyName, l.memo, j.id AS journalId, j.date, j.kind, j.number, j.narration, j.refType, j.refId,
      (SELECT GROUP_CONCAT(name, ', ') FROM (SELECT DISTINCT a2.name FROM AcLine l2 JOIN AcAccount a2 ON a2.id = l2.accountId WHERE l2.journalId = j.id AND l2.accountId != l.accountId)) AS against
    FROM AcLine l JOIN AcJournal j ON j.id = l.journalId WHERE l.accountId = ? AND j.date >= ? AND j.date <= ? ${pf}
    ORDER BY j.date, j.createdAt, l.position LIMIT ${LEDGER_ROWS}`).all(accountId, from, to, ...pa) as {
      id: string; debit: number; credit: number; partyName: string | null; memo: string | null; journalId: string; date: string; kind: string; number: string | null;
      narration: string | null; refType: string | null; refId: string | null; against: string | null;
    }[];
  let run = open;
  const rows = lines.map((l) => { run += l.debit - l.credit; return { ...l, balance: run }; });
  const sign = debitNature(a.type) ? 1 : -1;
  return {
    account: a, from, to, party: party ?? null, opening: open, closing: open + sums.d - sums.c, sign,
    debit: sums.d, credit: sums.c, rows, total: sums.n, truncated: sums.n > rows.length,
    parties: (g.prepare("SELECT DISTINCT partyName FROM AcLine WHERE accountId = ? AND partyName IS NOT NULL ORDER BY partyName").all(accountId) as { partyName: string }[]).map((r) => r.partyName),
  };
}

/** Money in and out of bank and cash accounts, grouped by what it was for. Opening balances count in the opening figure. */
export function cashFlow(from: string, to: string) {
  const list = accounts.list(true);
  const byId = new Map(list.map((a) => [a.id, a]));
  const isCash = (a?: Account) => !!a && (a.sub === "bank" || a.sub === "cash");
  const g = acDb();
  const cashIds = list.filter(isCash).map((a) => a.id);
  const ph = cashIds.map(() => "?").join(",") || "''";
  const all = g.prepare(`SELECT l.journalId, l.accountId, l.debit, l.credit FROM AcLine l WHERE l.journalId IN (
      SELECT DISTINCT j.id FROM AcJournal j JOIN AcLine x ON x.journalId = j.id WHERE j.date >= ? AND j.date <= ? AND j.kind != 'opening' AND x.accountId IN (${ph}))`)
    .all(from, to, ...cashIds) as { journalId: string; accountId: string; debit: number; credit: number }[];
  const byJournal = new Map<string, typeof all>();
  for (const l of all) { const arr = byJournal.get(l.journalId); if (arr) arr.push(l); else byJournal.set(l.journalId, [l]); }
  const buckets = { operating: new Map<string, number>(), investing: new Map<string, number>(), financing: new Map<string, number>() };
  for (const ls of byJournal.values()) {
    const cash = ls.filter((l) => isCash(byId.get(l.accountId))).reduce((s, l) => s + l.debit - l.credit, 0);
    if (!cash) continue; // a transfer between own accounts
    const other = ls.filter((l) => !isCash(byId.get(l.accountId))).sort((x, y) => (y.debit + y.credit) - (x.debit + x.credit))[0];
    const a = other ? byId.get(other.accountId) : undefined;
    const cat = !a ? "operating" : a.sub === "fixed" ? "investing" : a.type === "equity" || a.sub === "loan" ? "financing" : "operating";
    const label = !a ? "Other" : a.sysKey === "ar" ? "Received from customers" : a.sysKey === "ap" ? "Paid to vendors" : a.sub === "tax" ? "Taxes (GST, TDS)" : a.name;
    buckets[cat].set(label, (buckets[cat].get(label) ?? 0) + cash);
  }
  const toRows = (m: Map<string, number>) => [...m.entries()].map(([label, amount]) => ({ label, amount })).sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount));
  const operating = toRows(buckets.operating), investing = toRows(buckets.investing), financing = toRows(buckets.financing);
  const s = (r: { amount: number }[]) => r.reduce((x, y) => x + y.amount, 0);
  const opening = cashBefore(from, ph, cashIds) + openingsIn(from, to, ph, cashIds);
  return { from, to, opening, closing: opening + s(operating) + s(investing) + s(financing), operating, investing, financing,
    netOperating: s(operating), netInvesting: s(investing), netFinancing: s(financing) };
}
/** Bank and cash balance at the start of a day. */
function cashBefore(day: string, ph: string, ids: string[]) {
  return (acDb().prepare(`SELECT COALESCE(SUM(l.debit - l.credit),0) b FROM AcLine l JOIN AcJournal j ON j.id = l.journalId WHERE l.accountId IN (${ph}) AND j.date < ?`).get(...ids, day) as { b: number }).b;
}
/** Opening balances of bank and cash accounts posted within a period (they are a starting point, not money moving). */
function openingsIn(from: string, to: string, ph: string, ids: string[]) {
  return (acDb().prepare(`SELECT COALESCE(SUM(l.debit - l.credit),0) b FROM AcLine l JOIN AcJournal j ON j.id = l.journalId WHERE l.accountId IN (${ph}) AND j.kind = 'opening' AND j.date >= ? AND j.date <= ?`).get(...ids, from, to) as { b: number }).b;
}

// ── GST ──────────────────────────────────────────────────────────────────────

const HEADS = ["igst", "cgst", "sgst"] as const;
type Head = (typeof HEADS)[number];

/**
 * GSTR-3B style summary for a month (yyyy-mm): outward supplies from Invoicing, input credit from
 * bills, and the set-off. "To set off" uses the running balances at month end, so unpaid tax and
 * unused credit from earlier months carry forward.
 */
export function gstSummary(month: string) {
  const from = `${month}-01`;
  const to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const g = acDb();
  const period = totals(from, to);
  const id = (k: string) => accounts.sys(k).id;
  // Movement this month excluding set-off entries
  const setoffQ = g.prepare(`SELECT l.accountId, SUM(l.debit) debit, SUM(l.credit) credit FROM AcLine l JOIN AcJournal j ON j.id = l.journalId
    WHERE j.kind = 'gst' AND j.date >= ? AND j.date <= ? GROUP BY l.accountId`).all(from, to) as Bal[];
  const so = new Map(setoffQ.map((r) => [r.accountId, r]));
  const move = (key: string, credit: boolean) => {
    const b = period.get(id(key)), s = so.get(id(key));
    const d = ((b?.debit ?? 0) - (s?.debit ?? 0)) - ((b?.credit ?? 0) - (s?.credit ?? 0));
    return credit ? -d : d;
  };
  const output = Object.fromEntries(HEADS.map((h) => [h, move(`out_${h}`, true)])) as Record<Head, number>;
  const input = Object.fromEntries(HEADS.map((h) => [h, move(`in_${h}`, false)])) as Record<Head, number>;
  const taxableOut = (g.prepare(`SELECT COALESCE(SUM(taxable),0) t, COUNT(*) n FROM Invoice WHERE type = 'invoice' AND status NOT IN ('draft','cancelled') AND COALESCE(opening, 0) = 0 AND issueDate >= ? AND issueDate <= ?`).get(from, to) as { t: number; n: number });
  const purchases = g.prepare(`SELECT COALESCE(SUM(taxable),0) t, COALESCE(SUM(CASE WHEN claimItc = 1 THEN cgst + sgst + igst ELSE 0 END),0) itc, COUNT(*) n,
    COALESCE(SUM(CASE WHEN claimItc = 0 THEN cgst + sgst + igst ELSE 0 END),0) blocked FROM AcBill WHERE status != 'void' AND date >= ? AND date <= ?`).get(from, to) as { t: number; itc: number; n: number; blocked: number };

  // What's still to set off at month end (balances carry forward)
  const owed = Object.fromEntries(HEADS.map((h) => [h, -accBal(id(`out_${h}`), to)])) as Record<Head, number>;
  const credit = Object.fromEntries(HEADS.map((h) => [h, accBal(id(`in_${h}`), to)])) as Record<Head, number>;
  const setoff = setOff(owed, credit);
  const done = !!g.prepare("SELECT 1 FROM AcJournal WHERE kind = 'gst' AND src = ?").get(`gst:${month}`);
  return { month, from, to, invoices: taxableOut.n, taxableOut: taxableOut.t, output, bills: purchases.n, taxableIn: purchases.t, input, blockedItc: purchases.blocked,
    owed, credit, setoff, recorded: done };
}
function accBal(accountId: string, asOf: string) {
  return (acDb().prepare(`SELECT COALESCE(SUM(l.debit - l.credit),0) b FROM AcLine l JOIN AcJournal j ON j.id = l.journalId WHERE l.accountId = ? AND j.date <= ?`).get(accountId, asOf) as { b: number }).b;
}

/** Use input credit against output tax in the order the law sets: IGST credit first (IGST, then CGST, then SGST); CGST credit on CGST then IGST; SGST on SGST then IGST. */
export function setOff(owed: Record<Head, number>, credit: Record<Head, number>) {
  const due = { ...owed }, left = { ...credit };
  const used: { from: Head; to: Head; amount: number }[] = [];
  const take = (from: Head, to: Head) => {
    const n = Math.min(Math.max(0, left[from]), Math.max(0, due[to]));
    if (n > 0) { left[from] -= n; due[to] -= n; used.push({ from, to, amount: n }); }
  };
  take("igst", "igst"); take("igst", "cgst"); take("igst", "sgst");
  take("cgst", "cgst"); take("cgst", "igst");
  take("sgst", "sgst"); take("sgst", "igst");
  const cash = Object.fromEntries(HEADS.map((h) => [h, Math.max(0, due[h])])) as Record<Head, number>;
  return { used, cash, cashTotal: cash.igst + cash.cgst + cash.sgst, carryForward: left };
}

/** Post the month's set-off: output tax cleared by input credit, and the rest paid from a bank account. */
export function recordGstPayment(month: string, bankAccountId: string, date: string, reference: string | null, userId: string | null): string | null {
  const s = gstSummary(month);
  if (s.recorded) return "This month's GST is already recorded";
  // Later months already settled what was owed up to them: recording an earlier one now would pay it twice
  const later = acDb().prepare("SELECT src FROM AcJournal WHERE kind = 'gst' AND src > ? AND src < 'gst;' ORDER BY src LIMIT 1").get(`gst:${month}`) as { src: string } | undefined;
  if (later) return `GST for ${later.src.slice(4)} is already recorded, and it settled earlier months too. Record months in order.`;
  const lines: LineIn[] = [];
  const out = (h: Head) => accounts.sys(`out_${h}`).id, inp = (h: Head) => accounts.sys(`in_${h}`).id;
  const cleared = { igst: 0, cgst: 0, sgst: 0 } as Record<Head, number>;
  for (const u of s.setoff.used) { lines.push({ accountId: inp(u.from), credit: u.amount }); cleared[u.to] += u.amount; }
  for (const h of HEADS) {
    const total = cleared[h] + s.setoff.cash[h];
    if (total) lines.push({ accountId: out(h), debit: total, memo: `${h.toUpperCase()} for ${month}` });
  }
  if (s.setoff.cashTotal) lines.push({ accountId: bankAccountId, credit: s.setoff.cashTotal });
  if (!lines.length) return "Nothing to set off or pay for this month";
  acDb().transaction(() => {
    acDb().prepare("DELETE FROM AcLine WHERE journalId IN (SELECT id FROM AcJournal WHERE src = ?)").run(`gst:${month}`);
    acDb().prepare("DELETE FROM AcJournal WHERE src = ?").run(`gst:${month}`);
    const j = journals.createManual({ date, kind: "gst", narration: `GST for ${month}${reference ? ` · ${reference}` : ""}`, number: `GST/${month}`, createdBy: userId }, lines);
    acDb().prepare("UPDATE AcJournal SET src = ? WHERE id = ?").run(`gst:${month}`, j.id);
  })();
  return null;
}

// ── TDS ──────────────────────────────────────────────────────────────────────

const quarterOf = (date: string) => { const m = Number(date.slice(5, 7)); return m >= 4 && m <= 6 ? "Q1" : m <= 9 && m >= 7 ? "Q2" : m >= 10 ? "Q3" : "Q4"; };

/** TDS you deducted from vendors (to deposit and file in 26Q) and TDS customers deducted from you (claim against your tax). */
export function tdsReport(from: string, to: string) {
  const g = acDb();
  const deducted = g.prepare(`SELECT p.id, p.date, p.amount, p.tds, p.reference, b.id AS billId, b.number, b.vendorName, b.vendorId, b.tdsSection, b.tdsRate, b.taxable,
      v.pan FROM AcBillPayment p JOIN AcBill b ON b.id = p.billId LEFT JOIN AcVendor v ON v.id = b.vendorId
      WHERE p.tds > 0 AND p.date >= ? AND p.date <= ? ORDER BY p.date`).all(from, to) as {
        id: string; date: string; amount: number; tds: number; reference: string | null; billId: string; number: string; vendorName: string; vendorId: string | null;
        tdsSection: string | null; tdsRate: number; taxable: number; pan: string | null;
      }[];
  let byCustomer: { invoiceId: string; number: string; customerName: string; date: string; amount: number; tds: number; quarter: string }[] = [];
  try {
    byCustomer = (g.prepare(`SELECT p.invoiceId, i.number, i.customerName, p.paidOn AS date, p.amount, p.tds FROM InvoicePayment p JOIN Invoice i ON i.id = p.invoiceId
      WHERE p.tds > 0 AND p.paidOn >= ? AND p.paidOn <= ? ORDER BY p.paidOn`).all(from, to) as Omit<(typeof byCustomer)[number], "quarter">[]).map((r) => ({ ...r, quarter: quarterOf(r.date) }));
  } catch { /* Invoicing not used */ }
  const deposits = g.prepare(`SELECT j.id, j.date, j.narration, l.debit AS amount FROM AcJournal j JOIN AcLine l ON l.journalId = j.id
    WHERE j.kind = 'tds' AND l.accountId = ? AND l.debit > 0 AND j.date >= ? AND j.date <= ? ORDER BY j.date`).all(accounts.sys("tds_pay").id, from, to) as { id: string; date: string; narration: string | null; amount: number }[];
  const sections = new Map<string, { section: string; quarter: string; count: number; paid: number; tds: number }>();
  for (const d of deducted) {
    const k = `${d.tdsSection ?? "?"}|${quarterOf(d.date)}`;
    const s = sections.get(k) ?? { section: d.tdsSection ?? "Other", quarter: quarterOf(d.date), count: 0, paid: 0, tds: 0 };
    s.count++; s.paid += d.amount + d.tds; s.tds += d.tds; sections.set(k, s);
  }
  return {
    from, to, deducted: deducted.map((d) => ({ ...d, quarter: quarterOf(d.date) })), sections: [...sections.values()], deposits,
    payable: -accBal(accounts.sys("tds_pay").id, to), receivable: accBal(accounts.sys("tds_recv").id, to), byCustomer,
  };
}

// ── dashboard ────────────────────────────────────────────────────────────────

/** Home dashboard, laid out like Zoho Books: receivables, payables, cash flow, income and expense, top expenses, bank and credit cards. */
export function dashboard() {
  const today = acToday();
  const [fyStart, fyEnd] = fyRange(today);
  const g = acDb();
  const list = accounts.list();
  const t = totals(undefined, today);
  const bal = (a: Account) => natural(a, t.get(a.id));
  const money = list.filter((a) => a.sub === "bank" || a.sub === "cash" || a.sub === "credit_card").map((a) => ({ id: a.id, name: a.name, sub: a.sub, balance: bal(a) }));
  const ar = receivablesAging(today);
  const apRaw = payablesAging(today);
  const apBuckets = { current: 0, "1-15": 0, "16-30": 0, "31-45": 0, "45+": 0 } as Record<string, number>;
  for (const r of apRaw.rows) apBuckets[r.late <= 0 ? "current" : r.late <= 15 ? "1-15" : r.late <= 30 ? "16-30" : r.late <= 45 ? "31-45" : "45+"] += r.due;
  // Twelve months of the financial year
  const months: { month: string; income: number; expense: number; incoming: number; outgoing: number; cash: number }[] = [];
  const cashIds = list.filter((a) => a.sub === "bank" || a.sub === "cash").map((a) => a.id);
  const ph = cashIds.map(() => "?").join(",") || "''";
  const flows = g.prepare(`SELECT substr(j.date,1,7) m, j.id, SUM(l.debit - l.credit) net FROM AcLine l JOIN AcJournal j ON j.id = l.journalId
    WHERE l.accountId IN (${ph}) AND j.date >= ? AND j.date <= ? AND j.kind != 'opening' GROUP BY j.id`).all(...cashIds, fyStart, fyEnd) as { m: string; id: string; net: number }[];
  const opening = cashBefore(fyStart, ph, cashIds) + openingsIn(fyStart, today, ph, cashIds);
  // Income and expense per month in one pass
  const pm = new Map<string, { income: number; expense: number }>();
  for (const r of g.prepare(`SELECT substr(j.date,1,7) m, a.type, SUM(l.debit) d, SUM(l.credit) c FROM AcLine l JOIN AcJournal j ON j.id = l.journalId JOIN AcAccount a ON a.id = l.accountId
    WHERE a.type IN ('income','expense') AND j.date >= ? AND j.date <= ? GROUP BY m, a.type`).all(fyStart, today) as { m: string; type: string; d: number; c: number }[]) {
    const e = pm.get(r.m) ?? { income: 0, expense: 0 };
    if (r.type === "income") e.income += r.c - r.d; else e.expense += r.d - r.c;
    pm.set(r.m, e);
  }
  let run = opening;
  for (let i = 0; i < 12; i++) {
    const m = new Date(Date.UTC(Number(fyStart.slice(0, 4)), 3 + i, 1));
    const from = m.toISOString().slice(0, 10);
    const key = from.slice(0, 7);
    const p = from <= today ? pm.get(key) ?? { income: 0, expense: 0 } : null;
    const fl = flows.filter((f) => f.m === key);
    const incoming = fl.filter((f) => f.net > 0).reduce((s, f) => s + f.net, 0), outgoing = -fl.filter((f) => f.net < 0).reduce((s, f) => s + f.net, 0);
    run += incoming - outgoing;
    months.push({ month: key, income: p?.income ?? 0, expense: p?.expense ?? 0, incoming, outgoing, cash: from <= today ? run : NaN });
  }
  const pl = profitAndLoss(fyStart, today);
  const gst = gstSummary(today.slice(0, 7));
  return {
    today, fy: [fyStart, fyEnd], money,
    receivables: { total: ar.total, buckets: ar.buckets, count: ar.rows.length },
    payables: { total: apRaw.total, buckets: apBuckets, count: apRaw.rows.length },
    cashflow: { opening, incoming: months.reduce((s, m) => s + m.incoming, 0), outgoing: months.reduce((s, m) => s + m.outgoing, 0), closing: run },
    months: months.map((m) => ({ ...m, cash: Number.isNaN(m.cash) ? null : m.cash })),
    income: pl.totalIncome, expenses: pl.totalExpenses, profit: pl.netProfit,
    topExpenses: [...pl.cogs, ...pl.expenses, ...pl.otherExpenses].sort((x, y) => y.amount - x.amount).slice(0, 6),
    gstDue: gst.setoff.cashTotal, gstMonth: gst.month, tdsPayable: -accBal(accounts.sys("tds_pay").id, today),
  };
}

/** Customers and vendors with what they owe / are owed, from the receivable and payable accounts. */
export function partyBalances(kind: "customer" | "vendor", asOf: string) {
  const acc = accounts.sys(kind === "customer" ? "ar" : "ap");
  const rows = acDb().prepare(`SELECT l.partyName AS name, l.partyId AS id, SUM(l.debit) debit, SUM(l.credit) credit FROM AcLine l JOIN AcJournal j ON j.id = l.journalId
    WHERE l.accountId = ? AND j.date <= ? AND l.partyName IS NOT NULL GROUP BY l.partyName ORDER BY l.partyName COLLATE NOCASE`).all(acc.id, asOf) as { name: string; id: string | null; debit: number; credit: number }[];
  return rows.map((r) => ({ ...r, balance: kind === "customer" ? r.debit - r.credit : r.credit - r.debit })).filter((r) => r.balance !== 0);
}

/** Bills still owed, bucketed by how late they are. */
export function payablesAging(asOf: string) {
  // Owed on that date: payments made after it don't count yet
  const rows = (acDb().prepare(`SELECT b.id, b.number, b.billNo, b.vendorName, b.vendorId, b.date, b.dueDate,
      b.total - COALESCE((SELECT SUM(p.amount + p.tds) FROM AcBillPayment p WHERE p.billId = b.id AND p.date <= ?), 0) AS due
    FROM AcBill b WHERE b.kind = 'bill' AND b.status != 'void' AND b.date <= ? ORDER BY b.dueDate`).all(asOf, asOf) as
    { id: string; number: string; billNo: string | null; vendorName: string; vendorId: string | null; date: string; dueDate: string | null; due: number }[]).filter((r) => r.due > 0);
  const days = (d: string | null) => (d ? Math.floor((Date.parse(asOf) - Date.parse(d)) / 864e5) : 0);
  const out = rows.map((r) => { const late = days(r.dueDate); return { ...r, late, bucket: late <= 0 ? "current" : late <= 30 ? "1-30" : late <= 60 ? "31-60" : "60+" }; });
  const buckets = { current: 0, "1-30": 0, "31-60": 0, "60+": 0 } as Record<string, number>;
  for (const r of out) buckets[r.bucket] += r.due;
  return { asOf, rows: out, buckets, total: out.reduce((s, r) => s + r.due, 0) };
}

// ── Zoho-style lists: payments made / received, customers ────────────────────

/** Every payment made against bills and expenses (Purchases → Payments made). */
export function paymentsMade(from?: string, to?: string) {
  const where: string[] = [], args: string[] = [];
  if (from) { where.push("p.date >= ?"); args.push(from); }
  if (to) { where.push("p.date <= ?"); args.push(to); }
  return acDb().prepare(`SELECT p.id, p.date, p.amount, p.tds, p.reference, b.id AS billId, b.kind, b.number, b.billNo, b.vendorName, b.vendorId, a.name AS paidThrough
    FROM AcBillPayment p JOIN AcBill b ON b.id = p.billId LEFT JOIN AcAccount a ON a.id = p.accountId ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY p.date DESC, p.createdAt DESC LIMIT 1000`).all(...args) as { id: string; date: string; amount: number; tds: number; reference: string | null; billId: string; kind: string; number: string; billNo: string | null; vendorName: string; vendorId: string | null; paidThrough: string | null }[];
}

/** Every payment recorded on invoices (Sales → Payments received), with the account it went into. */
export function paymentsReceived(from?: string, to?: string) {
  const where: string[] = [], args: string[] = [];
  if (from) { where.push("p.paidOn >= ?"); args.push(from); }
  if (to) { where.push("p.paidOn <= ?"); args.push(to); }
  try {
    const rows = acDb().prepare(`SELECT p.id, p.paidOn AS date, p.amount, p.tds, p.method, p.reference, p.accountId, i.id AS invoiceId, i.number, i.customerName
      FROM InvoicePayment p JOIN Invoice i ON i.id = p.invoiceId ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY p.paidOn DESC, p.createdAt DESC LIMIT 1000`).all(...args) as
      { id: string; date: string; amount: number; tds: number; method: string | null; reference: string | null; accountId: string | null; invoiceId: string; number: string; customerName: string }[];
    // Where each one went in the books (the receipt entry's money line)
    const into = acDb().prepare(`SELECT a.name FROM AcJournal j JOIN AcLine l ON l.journalId = j.id JOIN AcAccount a ON a.id = l.accountId WHERE j.src = ? AND l.debit > 0 AND a.sub IN ('bank','cash','credit_card') LIMIT 1`);
    return rows.map((r) => ({ ...r, depositTo: (into.get(`invpay:${r.id}`) as { name: string } | undefined)?.name ?? null }));
  } catch { return []; }
}

/** Customers billed in Invoicing: what they owe, and how much they've been billed. */
export function customerList() {
  try {
    const today = acToday();
    return acDb().prepare(`SELECT customerName AS name, MAX(customerGstin) AS gstin, MAX(customerEmail) AS email, MAX(customerPhone) AS phone,
        MAX(COALESCE(companyId, contactId)) AS contactRef, MAX(companyId) AS companyId, MAX(contactId) AS contactId,
        COUNT(*) AS invoices, SUM(total) AS billed, SUM(paid) AS received, SUM(CASE WHEN status IN ('sent','partial') THEN total - paid ELSE 0 END) AS receivable,
        SUM(CASE WHEN status IN ('sent','partial') AND dueDate < ? THEN total - paid ELSE 0 END) AS overdue, MAX(issueDate) AS lastInvoice
      FROM Invoice WHERE type = 'invoice' AND status NOT IN ('draft','cancelled') GROUP BY customerName COLLATE NOCASE ORDER BY receivable DESC, name COLLATE NOCASE`).all(today) as
      { name: string; gstin: string | null; email: string | null; phone: string | null; companyId: string | null; contactId: string | null; invoices: number; billed: number; received: number; receivable: number; overdue: number; lastInvoice: string }[];
  } catch { return []; }
}

/** Receivables by age, from open invoices (AR Aging Summary). */
export function receivablesAging(asOf: string) {
  let rows: { id: string; number: string; customerName: string; issueDate: string; dueDate: string | null; due: number }[] = [];
  try {
    rows = (acDb().prepare(`SELECT i.id, i.number, i.customerName, i.issueDate, i.dueDate,
        i.total - COALESCE((SELECT SUM(p.amount + p.tds) FROM InvoicePayment p WHERE p.invoiceId = i.id AND p.paidOn <= ?), 0) AS due
      FROM Invoice i WHERE i.type = 'invoice' AND i.status NOT IN ('draft','cancelled') AND i.issueDate <= ? ORDER BY i.dueDate`).all(asOf, asOf) as typeof rows).filter((r) => r.due > 0);
  } catch { /* Invoicing not used */ }
  const days = (d: string | null) => (d ? Math.floor((Date.parse(asOf) - Date.parse(d)) / 864e5) : 0);
  const out = rows.map((r) => { const late = days(r.dueDate); return { ...r, late, bucket: late <= 0 ? "current" : late <= 15 ? "1-15" : late <= 30 ? "16-30" : late <= 45 ? "31-45" : "45+" }; });
  const buckets = { current: 0, "1-15": 0, "16-30": 0, "31-45": 0, "45+": 0 } as Record<string, number>;
  for (const r of out) buckets[r.bucket] += r.due;
  return { asOf, rows: out, buckets, total: out.reduce((s, r) => s + r.due, 0) };
}

/** Spending by account (Expenses by Category) and by vendor (Purchases by Vendor) for a period. */
export function purchasesSummary(from: string, to: string) {
  const g = acDb();
  const byVendor = g.prepare(`SELECT vendorName AS name, vendorId, COUNT(*) AS count, SUM(taxable) AS taxable, SUM(total) AS total FROM AcBill WHERE status != 'void' AND date >= ? AND date <= ?
    GROUP BY vendorName COLLATE NOCASE ORDER BY total DESC`).all(from, to) as { name: string; vendorId: string | null; count: number; taxable: number; total: number }[];
  const pl = profitAndLoss(from, to);
  return { from, to, byVendor, byCategory: [...pl.cogs, ...pl.expenses, ...pl.otherExpenses].sort((a, b) => b.amount - a.amount) };
}

/** Each account's opening, movement and closing for a period (General Ledger summary). */
export function generalLedger(from: string, to: string) {
  const before = new Date(Date.parse(from + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);
  const open = totals(undefined, before), move = totals(from, to);
  return { from, to, rows: accounts.list(true).map((a) => {
    const o = (open.get(a.id)?.debit ?? 0) - (open.get(a.id)?.credit ?? 0), d = move.get(a.id)?.debit ?? 0, c = move.get(a.id)?.credit ?? 0;
    return { id: a.id, code: a.code, name: a.name, type: a.type, opening: o, debit: d, credit: c, closing: o + d - c };
  }).filter((r) => r.opening || r.debit || r.credit) };
}
