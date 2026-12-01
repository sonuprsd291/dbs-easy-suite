/**
 * DBS Easy Accounts: bank statements. Import a CSV from the bank, then match each line to an entry
 * already in the books, or create one from it (an expense, an invoice payment, a bill payment…).
 */
import crypto from "crypto";
import { createId } from "@paralleldrive/cuid2";
import { parseCsv } from "@/lib/csv";
import { accounts, acDb, bills, journals, lockError, replaceSrc, resetSalesSync, syncSales, unpostSrc } from "@/lib/accounts-db";
import { addPayment, getInvoice } from "@/lib/invoice-db";

export type BankLine = {
  id: string; accountId: string; date: string; description: string; reference: string | null; amount: number;
  status: "new" | "matched" | "ignored"; journalId: string | null; createdAt: string;
};

const d = acDb;

// ── reading a bank's CSV ─────────────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** 31/10/2026, 31-10-26, 2026-10-31, 31-Oct-2026, 31 Oct 26 → 2026-10-31 */
export function parseBankDate(v: string): string | null {
  const s = v.trim().split(/[ T]/).length > 3 ? v.trim().split(" ").slice(0, 3).join(" ") : v.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return fmt(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/);
  if (m) return fmt(year(+m[3]), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ,]+(\d{2,4})/);
  if (m) { const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1; return mo ? fmt(year(+m[3]), mo, +m[1]) : null; }
  return null;
}
const year = (y: number) => (y < 100 ? 2000 + y : y);
function fmt(y: number, m: number, day: number) {
  if (m < 1 || m > 12 || day < 1 || day > 31 || y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
const money = (v: string | undefined) => {
  if (!v) return 0;
  const neg = /^\(.*\)$/.test(v.trim()) || /-/.test(v.trim().slice(0, 1));
  const n = Number(v.replace(/[₹,\s()]|INR|Rs\.?|Dr|Cr/gi, "").replace(/^-/, ""));
  return Number.isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : 0;
};

/** Find the columns in a bank's export: date, description, reference, and either withdrawal/deposit or one amount column. */
export function readStatement(text: string): { rows: { date: string; description: string; reference: string | null; amount: number }[] } | { error: string } {
  const all = parseCsv(text);
  const hi = all.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /(narration|description|particular|details|remark|withdraw|debit|deposit|credit|amount)/i.test(c)));
  if (hi < 0) return { error: "Couldn't find the header row. The file needs a Date column and either Withdrawal/Deposit (Debit/Credit) columns or an Amount column." };
  const h = all[hi].map((c) => c.trim().toLowerCase());
  const taken = new Set<number>();
  const col = (re: RegExp, not?: RegExp) => h.findIndex((c, i) => !taken.has(i) && re.test(c) && !(not && not.test(c)));
  // A Dr/Cr (type) column first, so "Debit/Credit" isn't mistaken for a withdrawal or deposit column
  const typ = col(/(dr|debit)\s*\/\s*(cr|credit)|(cr|credit)\s*\/\s*(dr|debit)|^type$|^(txn|transaction|tran) type$/);
  if (typ >= 0) taken.add(typ);
  const date = col(/(txn|tran|transaction|post).*date|^date$/) >= 0 ? col(/(txn|tran|transaction|post).*date|^date$/) : col(/date/, /value/);
  const desc = col(/narration|description|particular|details|remark/);
  const ref = col(/ref|cheque|chq|utr|instrument/, /date/);
  const out = col(/withdraw|debit|paid out|^dr\b|dr amount/, /date|card/);
  const inn = col(/deposit|credit|paid in|^cr\b|cr amount/, /date|card/);
  const amt = col(/^amount|amount \(|transaction amount/);
  if (date < 0 || (out < 0 && inn < 0 && amt < 0)) return { error: "Couldn't find the Date and amount columns in this file." };
  // One amount column with a Dr/Cr column beats loosely named withdrawal/deposit columns
  const split = (out >= 0 || inn >= 0) && !(amt >= 0 && typ >= 0);
  const rows: { date: string; description: string; reference: string | null; amount: number }[] = [];
  for (const r of all.slice(hi + 1)) {
    const dt = parseBankDate(r[date] ?? "");
    if (!dt) continue; // totals, footers, blank lines
    let amount = 0;
    if (split) amount = Math.abs(money(r[inn])) - Math.abs(money(r[out]));
    else {
      amount = money(r[amt]);
      // "DR", "Debit", "1,234.00 Dr" and "1234.00DR" all mean money out
      // The Dr/Cr column decides; when it's missing or blank, a suffix on the amount does
      const side = (v: string | undefined) => { const t = (v ?? "").trim().toLowerCase(); return /(^|[\d\s.])dr\.?$|^d$|debit|withdraw/.test(t) ? -1 : /(^|[\d\s.])cr\.?$|^c$|credit|deposit/.test(t) ? 1 : 0; };
      const sgn = (typ >= 0 ? side(r[typ]) : 0) || side(r[amt]);
      if (sgn) amount = sgn * Math.abs(amount);
    }
    if (!amount) continue;
    rows.push({ date: dt, description: ((desc >= 0 ? r[desc] : "") ?? "").trim().slice(0, 300) || "(no description)", reference: ref >= 0 ? (r[ref] ?? "").trim().slice(0, 80) || null : null, amount });
  }
  if (!rows.length) return { error: "No transactions found in the file." };
  return { rows };
}

// ── storing and matching ─────────────────────────────────────────────────────

export function importStatement(accountId: string, text: string): { error: string } | { added: number; skipped: number; matched: number; from: string; to: string } {
  const parsed = readStatement(text);
  if ("error" in parsed) return parsed;
  const g = d();
  const seen = new Map<string, number>();
  let added = 0, skipped = 0, matched = 0;
  const ins = g.prepare("INSERT OR IGNORE INTO AcBankLine (id, accountId, date, description, reference, amount, hash, createdAt) VALUES (?,?,?,?,?,?,?,?)");
  const newIds: string[] = [];
  g.transaction(() => {
    for (const r of parsed.rows) {
      const base = `${r.date}|${r.amount}|${r.description}|${r.reference ?? ""}`;
      const n = (seen.get(base) ?? 0) + 1; seen.set(base, n); // two identical lines in one file are both kept
      const id = createId();
      const res = ins.run(id, accountId, r.date, r.description, r.reference, r.amount, crypto.createHash("sha1").update(`${base}|${n}`).digest("hex"), new Date().toISOString());
      if (res.changes) { added++; newIds.push(id); } else skipped++;
    }
    // Lines with exactly one entry of the same amount within 3 days are matched straight away
    for (const id of newIds) {
      const c = candidates(id, 3);
      if (c.length === 1) { g.prepare("UPDATE AcBankLine SET status = 'matched', journalId = ? WHERE id = ?").run(c[0].journalId, id); matched++; }
    }
  })();
  const dates = parsed.rows.map((r) => r.date).sort();
  return { added, skipped, matched, from: dates[0], to: dates[dates.length - 1] };
}

export function lines(accountId: string, status?: string): (BankLine & { journalNarration: string | null; journalDate: string | null })[] {
  return d().prepare(`SELECT b.*, j.narration AS journalNarration, j.date AS journalDate FROM AcBankLine b LEFT JOIN AcJournal j ON j.id = b.journalId
    WHERE b.accountId = ? ${status ? "AND b.status = ?" : ""} ORDER BY b.date DESC, b.createdAt DESC LIMIT 1000`).all(...(status ? [accountId, status] : [accountId])) as never;
}
export const getLine = (id: string) => d().prepare("SELECT * FROM AcBankLine WHERE id = ?").get(id) as BankLine | undefined;

/** Entries on this account for the same amount, near the date, not matched to another statement line yet. */
export function candidates(lineId: string, days = 10) {
  const l = getLine(lineId);
  if (!l) return [];
  const dt = (n: number) => new Date(Date.parse(l.date + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const rows = d().prepare(`SELECT j.id AS journalId, j.date, j.narration, j.number, j.kind FROM AcLine x JOIN AcJournal j ON j.id = x.journalId
    WHERE x.accountId = ? AND ${l.amount > 0 ? "x.debit" : "x.credit"} = ? AND j.date >= ? AND j.date <= ?
    AND NOT EXISTS (SELECT 1 FROM AcBankLine b WHERE b.journalId = j.id AND b.accountId = x.accountId AND b.id != ?)
    ORDER BY ABS(julianday(j.date) - julianday(?))`).all(l.accountId, Math.abs(l.amount), dt(-days), dt(days), l.id, l.date) as { journalId: string; date: string; narration: string | null; number: string | null; kind: string }[];
  return rows;
}

export type LineAction =
  | { action: "match"; journalId: string } | { action: "unmatch" } | { action: "ignore" } | { action: "unignore" }
  | { action: "create"; accountId: string; narration?: string }
  | { action: "invoice"; invoiceId: string; tds?: number }
  | { action: "bill"; billId: string; tds?: number };

/** TDS sent with a statement action: whole paise, not negative; null when it isn't a number. */
const tdsIn = (v: unknown) => { const n = Math.round(Number(v ?? 0)); return Number.isFinite(n) && n >= 0 ? n : null; };

export async function actOnLine(lineId: string, a: LineAction, userId: string | null): Promise<string | null> {
  const g = d();
  const l = getLine(lineId);
  if (!l) return "Statement line not found";
  const lockErr = a.action === "create" || a.action === "invoice" || a.action === "bill" ? lockError(l.date) : null;
  if (lockErr) return lockErr;
  const made = l.journalId ? g.prepare("SELECT src, date FROM AcJournal WHERE id = ?").get(l.journalId) as { src: string | null; date: string } | undefined : undefined;
  const madeHere = made?.src === `bank:${l.id}`;
  const set = (status: BankLine["status"], journalId: string | null) => g.prepare("UPDATE AcBankLine SET status = ?, journalId = ? WHERE id = ?").run(status, journalId, lineId);
  if (a.action === "unmatch") {
    // An entry made from this line goes with it (not when the books are closed for its date)
    if (madeHere) { const le = lockError(made.date); if (le) return le; unpostSrc(`bank:${l.id}`); }
    set("new", null); return null;
  }
  if (a.action === "ignore") {
    if (l.status === "matched") return "Undo the match first";
    set("ignored", null); return null;
  }
  if (a.action === "unignore") { set("new", null); return null; }
  if (l.status === "matched") return "This line is already matched";
  if (a.action === "match") {
    if (!candidates(lineId, 60).some((c) => c.journalId === a.journalId)) return "That entry doesn't match this line's account and amount";
    set("matched", a.journalId); return null;
  }
  if (a.action === "create") {
    const acc = accounts.get(a.accountId);
    if (!acc || acc.id === l.accountId) return "Choose what this money was for";
    if (acc.sysKey === "ar" || acc.sysKey === "ap") return "For customers and vendors, pick the invoice or bill instead";
    const amt = Math.abs(l.amount), inflow = l.amount > 0;
    replaceSrc(`bank:${l.id}`, { date: l.date, kind: "bank", narration: a.narration?.trim() || l.description, refType: "bankline", refId: l.id, createdBy: userId }, [
      { accountId: l.accountId, debit: inflow ? amt : 0, credit: inflow ? 0 : amt },
      { accountId: acc.id, debit: inflow ? 0 : amt, credit: inflow ? amt : 0, memo: l.reference },
    ]);
    const j = g.prepare("SELECT id FROM AcJournal WHERE src = ?").get(`bank:${l.id}`) as { id: string };
    set("matched", j.id); return null;
  }
  if (a.action === "invoice") {
    if (l.amount <= 0) return "Only money coming in can pay an invoice";
    const inv = getInvoice(a.invoiceId);
    if (!inv || inv.type !== "invoice" || ["draft", "cancelled", "paid"].includes(inv.status)) return "Pick an unpaid invoice";
    const tds = tdsIn(a.tds);
    if (tds === null) return "Enter the TDS as an amount";
    if (l.amount + tds > inv.total - inv.paid) return "That's more than what's due on the invoice";
    // Payment, books and match together: a failure leaves nothing half done
    try {
      g.transaction(() => {
        const after = addPayment(inv.id, { amount: l.amount, paidOn: l.date, method: "Bank transfer", reference: l.reference || l.description.slice(0, 100), tds, accountId: l.accountId });
        syncSales(true);
        const pid = after?.payments.find((p) => !inv.payments.some((q) => q.id === p.id))?.id;
        const j = pid ? g.prepare("SELECT id FROM AcJournal WHERE src = ?").get(`invpay:${pid}`) as { id: string } | undefined : undefined;
        if (!j) throw new Error("Couldn't add the payment to the books");
        set("matched", j.id);
      })();
    } catch (e) { resetSalesSync(); throw e; }
    return null;
  }
  if (a.action === "bill") {
    if (l.amount >= 0) return "Only money going out can pay a bill";
    const tds = tdsIn(a.tds);
    if (tds === null) return "Enter the TDS as an amount";
    return g.transaction(() => {
      const r = bills.addPayment(a.billId, { date: l.date, accountId: l.accountId, amount: -l.amount, tds, reference: l.reference || l.description.slice(0, 100) });
      if (typeof r === "string") return r;
      const j = g.prepare("SELECT id FROM AcJournal WHERE src = ?").get(`billpay:${r.paymentId}`) as { id: string } | undefined;
      set("matched", j?.id ?? null); return null;
    })();
  }
  return "Unknown action";
}

/** Statement vs books for one account. */
export function reconSummary(accountId: string) {
  const g = d();
  const c = g.prepare(`SELECT status, COUNT(*) n, COALESCE(SUM(amount),0) s FROM AcBankLine WHERE accountId = ? GROUP BY status`).all(accountId) as { status: string; n: number; s: number }[];
  const by = (k: string) => c.find((x) => x.status === k) ?? { n: 0, s: 0 };
  const last = g.prepare("SELECT MAX(date) d FROM AcBankLine WHERE accountId = ?").get(accountId) as { d: string | null };
  // Entries in the books on this account that no statement line covers yet
  const unreconciled = last.d ? (g.prepare(`SELECT COUNT(DISTINCT j.id) n FROM AcLine x JOIN AcJournal j ON j.id = x.journalId WHERE x.accountId = ? AND j.date <= ? AND j.kind != 'opening'
    AND NOT EXISTS (SELECT 1 FROM AcBankLine b WHERE b.journalId = j.id AND b.accountId = x.accountId)`).get(accountId, last.d) as { n: number }).n : 0;
  return { new: by("new").n, matched: by("matched").n, ignored: by("ignored").n, lastDate: last.d, unreconciledEntries: unreconciled };
}

export function transfer(fromId: string, toId: string, amount: number, date: string, narration: string | null, userId: string | null) {
  return journals.createManual({ date, kind: "transfer", narration: narration || "Transfer", createdBy: userId }, [
    { accountId: toId, debit: amount }, { accountId: fromId, credit: amount },
  ]);
}
