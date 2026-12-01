/**
 * DBS Easy Accounts: double-entry books.
 *
 * Every money event becomes a balanced journal (debits = credits) on the chart of accounts:
 * - Invoicing's invoices and their payments are copied in automatically (syncSales), never edited here.
 * - Bills, expenses and vendor payments (with TDS), bank transfers, opening balances and manual
 *   journals are made here.
 * A journal made from a document carries `src` ("inv:<id>", "bill:<id>", "open:<accountId>"…) so it
 * can be rebuilt whenever the document changes. Money is whole paise. Dates are yyyy-mm-dd.
 */
import { createId } from "@paralleldrive/cuid2";
import { getDb, settings } from "@/lib/db";
import { getInvoice } from "@/lib/invoice-db";
import { financialYear, stateFromGstin, taxMode, type TaxMode } from "@/lib/gst";

export type AcType = "asset" | "liability" | "equity" | "income" | "expense";

/** Account types and groups, named as in Zoho Books so a chart of accounts maps across one to one. */
export const AC_TYPES: { id: AcType; label: string; subs: { id: string; label: string }[] }[] = [
  { id: "asset", label: "Assets", subs: [
    { id: "bank", label: "Bank" }, { id: "cash", label: "Cash" }, { id: "receivable", label: "Accounts Receivable" },
    { id: "tax", label: "Input Tax" }, { id: "current", label: "Other Current Asset" }, { id: "stock", label: "Stock" },
    { id: "fixed", label: "Fixed Asset" }, { id: "other", label: "Other Asset" },
  ] },
  { id: "liability", label: "Liabilities", subs: [
    { id: "payable", label: "Accounts Payable" }, { id: "credit_card", label: "Credit Card" }, { id: "tax", label: "Tax Payable" },
    { id: "current", label: "Other Current Liability" }, { id: "loan", label: "Long Term Liability" }, { id: "other", label: "Other Liability" },
  ] },
  { id: "equity", label: "Equity", subs: [{ id: "equity", label: "Equity" }] },
  { id: "income", label: "Income", subs: [{ id: "sales", label: "Income" }, { id: "other", label: "Other Income" }] },
  { id: "expense", label: "Expenses", subs: [{ id: "cogs", label: "Cost Of Goods Sold" }, { id: "expense", label: "Expense" }, { id: "other", label: "Other Expense" }] },
];
/** Accounts money moves through (Banking): bank, cash and credit cards. */
export const MONEY_SUBS = ["bank", "cash", "credit_card"];
export const isMoneyAccount = (a: { sub: string } | null | undefined) => !!a && MONEY_SUBS.includes(a.sub);
/** Assets and expenses grow with debits; the rest with credits. */
export const debitNature = (t: AcType) => t === "asset" || t === "expense";

export interface Account {
  id: string; code: string; name: string; type: AcType; sub: string; sysKey: string | null; description: string | null;
  bankName: string | null; accountNo: string | null; ifsc: string | null; openingBalance: number; archived: boolean;
  createdAt: string; updatedAt: string;
}

export interface JournalLine {
  id: string; journalId: string; accountId: string; debit: number; credit: number;
  partyType: "customer" | "vendor" | null; partyId: string | null; partyName: string | null; memo: string | null; position: number;
}
export interface Journal {
  id: string; number: string | null; date: string; kind: string; src: string | null; refType: string | null; refId: string | null;
  narration: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
}
export type JournalFull = Journal & { lines: (JournalLine & { accountName: string; accountCode: string })[]; total: number };

export interface Vendor {
  id: string; name: string; gstin: string | null; pan: string | null; state: string | null; email: string | null; phone: string | null;
  address: string | null; tdsSection: string | null; tdsRate: number; contactId: string | null; companyId: string | null; archived: boolean;
  createdAt: string; updatedAt: string;
}

export type BillItem = { description: string; accountId: string; amount: number; gstRate: number };
export type BillKind = "bill" | "expense";
export type BillStatus = "open" | "partial" | "paid" | "void";
export interface Bill {
  id: string; kind: BillKind; number: string; vendorId: string | null; vendorName: string; vendorGstin: string | null; billNo: string | null;
  date: string; dueDate: string | null; placeOfSupply: string | null; taxMode: TaxMode; items: BillItem[];
  taxable: number; cgst: number; sgst: number; igst: number; total: number; claimItc: boolean;
  tdsSection: string | null; tdsRate: number; paid: number; status: BillStatus; paidFromAccountId: string | null;
  notes: string | null; attachments: { id: string; name: string; mime: string; size: number }[];
  createdBy: string | null; createdAt: string; updatedAt: string;
}
export interface BillPayment { id: string; billId: string; date: string; accountId: string; amount: number; tds: number; reference: string | null; createdAt: string }
export type BillFull = Bill & { payments: (BillPayment & { accountName: string })[]; due: number; overdue: boolean };

/**
 * Common TDS on payments to vendors. From 1 Apr 2026 the Income-tax Act, 2025 puts all of these in section 393
 * (rates unchanged); the 1961 section numbers are kept as the familiar names. Rates are suggestions per bill.
 */
export const TDS_SECTIONS: { id: string; label: string; rate: number }[] = [
  { id: "194C", label: "Contractors, company/firm (194C · s.393) 2%", rate: 2 },
  { id: "194C-I", label: "Contractors, individual/HUF (194C · s.393) 1%", rate: 1 },
  { id: "194J", label: "Professional fees (194J · s.393) 10%", rate: 10 },
  { id: "194J-T", label: "Technical services, royalty (194J · s.393) 2%", rate: 2 },
  { id: "194H", label: "Commission / brokerage (194H · s.393) 2%", rate: 2 },
  { id: "194I-B", label: "Rent of land/building (194I · s.393) 10%", rate: 10 },
  { id: "194I-P", label: "Rent of plant/machinery (194I · s.393) 2%", rate: 2 },
  { id: "194A", label: "Interest other than securities (194A · s.393) 10%", rate: 10 },
  { id: "194Q", label: "Purchase of goods (194Q · s.393) 0.1%", rate: 0.1 },
];

// ── storage ──────────────────────────────────────────────────────────────────

let ready = false;
export function acDb() {
  const g = getDb();
  if (!ready) {
    g.exec(`
      CREATE TABLE IF NOT EXISTS AcAccount (
        id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, sub TEXT NOT NULL,
        sysKey TEXT UNIQUE, description TEXT, bankName TEXT, accountNo TEXT, ifsc TEXT,
        openingBalance INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0,
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS AcJournal (
        id TEXT PRIMARY KEY, number TEXT, date TEXT NOT NULL, kind TEXT NOT NULL, src TEXT,
        refType TEXT, refId TEXT, narration TEXT, createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_acj_date ON AcJournal(date);
      CREATE INDEX IF NOT EXISTS idx_acj_src ON AcJournal(src);
      CREATE TABLE IF NOT EXISTS AcLine (
        id TEXT PRIMARY KEY, journalId TEXT NOT NULL REFERENCES AcJournal(id) ON DELETE CASCADE,
        accountId TEXT NOT NULL, debit INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0,
        partyType TEXT, partyId TEXT, partyName TEXT, memo TEXT, position INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_acl_journal ON AcLine(journalId);
      CREATE INDEX IF NOT EXISTS idx_acl_account ON AcLine(accountId);
      CREATE TABLE IF NOT EXISTS AcVendor (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, gstin TEXT, pan TEXT, state TEXT, email TEXT, phone TEXT, address TEXT,
        tdsSection TEXT, tdsRate REAL NOT NULL DEFAULT 0, contactId TEXT, companyId TEXT, archived INTEGER NOT NULL DEFAULT 0,
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS AcBill (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, number TEXT NOT NULL, vendorId TEXT, vendorName TEXT NOT NULL, vendorGstin TEXT, billNo TEXT,
        date TEXT NOT NULL, dueDate TEXT, placeOfSupply TEXT, taxMode TEXT NOT NULL DEFAULT 'intra', items TEXT NOT NULL DEFAULT '[]',
        taxable INTEGER NOT NULL DEFAULT 0, cgst INTEGER NOT NULL DEFAULT 0, sgst INTEGER NOT NULL DEFAULT 0, igst INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL DEFAULT 0, claimItc INTEGER NOT NULL DEFAULT 1, tdsSection TEXT, tdsRate REAL NOT NULL DEFAULT 0,
        paid INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', paidFromAccountId TEXT, notes TEXT,
        attachments TEXT NOT NULL DEFAULT '[]', createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_acbill_date ON AcBill(date);
      CREATE INDEX IF NOT EXISTS idx_acbill_vendor ON AcBill(vendorId);
      CREATE TABLE IF NOT EXISTS AcBillPayment (
        id TEXT PRIMARY KEY, billId TEXT NOT NULL REFERENCES AcBill(id) ON DELETE CASCADE, date TEXT NOT NULL, accountId TEXT NOT NULL,
        amount INTEGER NOT NULL, tds INTEGER NOT NULL DEFAULT 0, reference TEXT, createdAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_acbillpay_bill ON AcBillPayment(billId);
      CREATE TABLE IF NOT EXISTS AcSync (ref TEXT PRIMARY KEY, sig TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS AcBankLine (
        id TEXT PRIMARY KEY, accountId TEXT NOT NULL, date TEXT NOT NULL, description TEXT NOT NULL, reference TEXT,
        amount INTEGER NOT NULL, hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', journalId TEXT, createdAt TEXT NOT NULL,
        UNIQUE (accountId, hash)
      );
      CREATE INDEX IF NOT EXISTS idx_acbank_acc ON AcBankLine(accountId, date);
      CREATE INDEX IF NOT EXISTS idx_acbank_journal ON AcBankLine(journalId);
    `);
    ready = true;
    seedAccounts(g);
    // The books start date is fixed once: the date existing openings were posted on, else this financial year's start
    if (!settings.get("ac.startDate")) {
      const first = g.prepare("SELECT MIN(date) d FROM AcJournal WHERE kind = 'opening' AND src >= 'open:' AND src < 'open;'").get() as { d: string | null };
      settings.set("ac.startDate", first.d || fyRange()[0]);
    }
  }
  return g;
}

/** The starter chart of accounts for an Indian small business. `sys` accounts are used by the books themselves. */
const STARTER: [code: string, name: string, type: AcType, sub: string, sys?: string][] = [
  // Default chart, named as in Zoho Books (India)
  ["1000", "Petty Cash", "asset", "cash", "cash"],
  ["1001", "Undeposited Funds", "asset", "cash"],
  ["1010", "Bank Account", "asset", "bank", "bank"],
  ["1100", "Accounts Receivable", "asset", "receivable", "ar"],
  ["1200", "Input CGST", "asset", "tax", "in_cgst"],
  ["1201", "Input SGST", "asset", "tax", "in_sgst"],
  ["1202", "Input IGST", "asset", "tax", "in_igst"],
  ["1210", "TDS Receivable", "asset", "current", "tds_recv"],
  ["1220", "Advance Tax", "asset", "current"],
  ["1300", "Employee Advance", "asset", "current"],
  ["1310", "Prepaid Expenses", "asset", "current"],
  ["1400", "Inventory Asset", "asset", "stock"],
  ["1500", "Furniture and Equipment", "asset", "fixed"],
  ["1510", "Computer Equipment", "asset", "fixed"],
  ["2000", "Accounts Payable", "liability", "payable", "ap"],
  ["2100", "Output CGST", "liability", "tax", "out_cgst"],
  ["2101", "Output SGST", "liability", "tax", "out_sgst"],
  ["2102", "Output IGST", "liability", "tax", "out_igst"],
  ["2200", "TDS Payable", "liability", "tax", "tds_pay"],
  ["2300", "Salaries Payable", "liability", "current"],
  ["2310", "Employee Reimbursements", "liability", "current", "reimb"],
  ["2320", "Unearned Revenue", "liability", "current"],
  ["2400", "Long Term Loans", "liability", "loan"],
  ["3000", "Owner's Equity", "equity", "equity", "capital"],
  ["3100", "Drawings", "equity", "equity", "drawings"],
  ["3200", "Opening Balance Offset", "equity", "equity", "opening"],
  ["4000", "Sales", "income", "sales", "sales"],
  ["4010", "General Income", "income", "sales"],
  ["4100", "Interest Income", "income", "other"],
  ["4110", "Late Fee Income", "income", "other"],
  ["4120", "Discount", "income", "other"],
  ["4130", "Shipping Charge", "income", "other"],
  ["4900", "Round Off", "income", "other", "roundoff"],
  ["5000", "Cost of Goods Sold", "expense", "cogs"],
  ["6000", "Rent Expense", "expense", "expense"],
  ["6010", "Salaries and Employee Wages", "expense", "expense"],
  ["6020", "Electricity and Utilities", "expense", "expense"],
  ["6030", "IT and Internet Expenses", "expense", "expense"],
  ["6031", "Telephone Expense", "expense", "expense"],
  ["6040", "Software and Subscriptions", "expense", "expense"],
  ["6050", "Advertising And Marketing", "expense", "expense"],
  ["6060", "Travel Expense", "expense", "expense"],
  ["6061", "Automobile Expense", "expense", "expense"],
  ["6062", "Lodging", "expense", "expense"],
  ["6070", "Office Supplies", "expense", "expense"],
  ["6080", "Consultant Expense", "expense", "expense"],
  ["6090", "Bank Fees and Charges", "expense", "expense", "bank_charges"],
  ["6100", "Repairs and Maintenance", "expense", "expense"],
  ["6110", "Meals and Entertainment", "expense", "expense"],
  ["6120", "Printing and Stationery", "expense", "expense"],
  ["6121", "Postage", "expense", "expense"],
  ["6130", "Insurance Expense", "expense", "expense"],
  ["6135", "Bad Debt", "expense", "expense"],
  ["6140", "Depreciation Expense", "expense", "other"],
  ["6145", "Exchange Gain or Loss", "expense", "other"],
  ["6150", "Other Expenses", "expense", "expense", "misc"],
  ["6160", "Uncategorized", "expense", "expense", "uncategorized"],
];
/** The first chart's names → Zoho Books names (accounts still carrying the old default name are renamed once). */
const OLD_NAMES: Record<string, string> = {
  "Cash in hand": "Petty Cash", "Bank account": "Bank Account", "Accounts receivable (customers)": "Accounts Receivable",
  "GST input: CGST": "Input CGST", "GST input: SGST": "Input SGST", "GST input: IGST": "Input IGST", "TDS receivable (deducted by customers)": "TDS Receivable",
  "Advances & deposits": "Employee Advance", "Furniture & fittings": "Furniture and Equipment", "Computers & equipment": "Computer Equipment",
  "Accounts payable (vendors)": "Accounts Payable", "GST output: CGST": "Output CGST", "GST output: SGST": "Output SGST", "GST output: IGST": "Output IGST",
  "TDS payable (deducted from vendors)": "TDS Payable", "Salaries payable": "Salaries Payable", "Reimbursements payable (paid by staff)": "Employee Reimbursements",
  "Loans": "Long Term Loans", "Owner's capital": "Owner's Equity", "Owner's drawings": "Drawings", "Opening balance adjustments": "Opening Balance Offset",
  "Other income": "General Income", "Interest received": "Interest Income", "Round off": "Round Off", "Purchases (cost of goods)": "Cost of Goods Sold",
  "Rent": "Rent Expense", "Salaries & wages": "Salaries and Employee Wages", "Electricity & utilities": "Electricity and Utilities", "Internet & phone": "IT and Internet Expenses",
  "Software & subscriptions": "Software and Subscriptions", "Advertising & marketing": "Advertising And Marketing", "Travel & conveyance": "Travel Expense",
  "Office supplies": "Office Supplies", "Professional fees": "Consultant Expense", "Bank charges": "Bank Fees and Charges", "Repairs & maintenance": "Repairs and Maintenance",
  "Food & refreshments": "Meals and Entertainment", "Printing & stationery": "Printing and Stationery", "Insurance": "Insurance Expense", "Depreciation": "Depreciation Expense",
  "Miscellaneous expenses": "Other Expenses",
};

function seedAccounts(g: ReturnType<typeof getDb>) {
  // Charts made before the Zoho Books naming: rename untouched defaults and add the accounts that were missing
  if (settings.get("ac.chartVersion") !== "2" && g.prepare("SELECT 1 FROM AcAccount LIMIT 1").get()) {
    g.transaction(() => {
      const ren = g.prepare("UPDATE AcAccount SET name = ?, updatedAt = ? WHERE name = ?");
      for (const [from, to] of Object.entries(OLD_NAMES)) ren.run(to, new Date().toISOString(), from);
      g.prepare("UPDATE AcAccount SET sub = 'current' WHERE sysKey = 'tds_recv'").run();
      const names = new Set((g.prepare("SELECT name FROM AcAccount").all() as { name: string }[]).map((r) => r.name.toLowerCase()));
      const codes = new Set((g.prepare("SELECT code FROM AcAccount").all() as { code: string }[]).map((r) => r.code));
      const ins = g.prepare("INSERT INTO AcAccount (id, code, name, type, sub, sysKey, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?)");
      const now = new Date().toISOString();
      for (const [code, name, type, sub, sys] of STARTER) {
        if (sys || names.has(name.toLowerCase())) continue;
        let c = code; while (codes.has(c)) c = String(Number(c) + 1);
        codes.add(c); ins.run(createId(), c, name, type, sub, null, now, now);
      }
    })();
    settings.set("ac.chartVersion", "2");
  }
  const have = new Set((g.prepare("SELECT sysKey FROM AcAccount WHERE sysKey IS NOT NULL").all() as { sysKey: string }[]).map((r) => r.sysKey));
  const empty = !(g.prepare("SELECT 1 FROM AcAccount LIMIT 1").get());
  if (empty) settings.set("ac.chartVersion", "2");
  const now = new Date().toISOString();
  const ins = g.prepare("INSERT INTO AcAccount (id, code, name, type, sub, sysKey, bankName, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?)");
  const bankName = settings.get("inv.bankName") || null;
  g.transaction(() => {
    for (const [code, name, type, sub, sys] of STARTER) {
      // A fresh install gets the whole chart; later, only missing system accounts are added back
      if (!empty && (!sys || have.has(sys))) continue;
      ins.run(createId(), code, sys === "bank" && bankName ? bankName : name, type, sub, sys ?? null, sys === "bank" ? bankName : null, now, now);
    }
  })();
}

// ── small helpers ────────────────────────────────────────────────────────────

const now = () => new Date().toISOString();
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const opt = (v: unknown, max: number) => str(v, max) || null;
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
export const acToday = () => {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: settings.get("game.tz") || "Asia/Kolkata" }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); }
};
/** Indian financial year that a date falls in, as [start, end] dates. */
export function fyRange(date: string = acToday()): [string, string] {
  const fy = financialYear(date + "T00:00:00");
  const y = Number(fy.slice(0, 4));
  return [`${y}-04-01`, `${y + 1}-03-31`];
}

/** A running number per financial year, e.g. EXP/2026-27/0007. */
function nextSeq(prefix: string, date: string): string {
  const fy = financialYear(date + "T00:00:00");
  const key = `ac.seq.${prefix}.${fy}`;
  const n = (Number(settings.get(key) ?? "0") || 0) + 1;
  settings.set(key, String(n));
  return `${prefix}/${fy}/${String(n).padStart(4, "0")}`;
}

// ── settings ─────────────────────────────────────────────────────────────────

export function acSettings() {
  const [fyStart] = fyRange();
  return {
    startDate: settings.get("ac.startDate") || fyStart,
    lockDate: settings.get("ac.lockDate") || "",
    depositAccountId: settings.get("ac.depositAccount") || "",
  };
}
export function saveAcSettings(v: { startDate?: string; lockDate?: string; depositAccountId?: string }): string | null {
  if (v.startDate !== undefined && v.startDate !== acSettings().startDate) {
    if (!isDate(v.startDate)) return "Books start date must be a date";
    if (accounts.list(true).some((a) => a.openingBalance)) { const l = lockError(acSettings().startDate, v.startDate); if (l) return l; }
    settings.set("ac.startDate", v.startDate); repostOpenings();
  }
  if (v.lockDate !== undefined) { if (v.lockDate && !isDate(v.lockDate)) return "Lock date must be a date"; settings.set("ac.lockDate", v.lockDate); }
  if (v.depositAccountId !== undefined) {
    if (v.depositAccountId && !["bank", "cash"].includes(accounts.get(v.depositAccountId)?.sub ?? "")) return "Pick a bank or cash account";
    // Only payments synced from now on go there: ones already in the books keep their account (and bank matches)
    settings.set("ac.depositAccount", v.depositAccountId);
  }
  return null;
}
/** Books are closed up to the lock date: nothing dated on or before it can be added, changed or removed here. */
export function lockError(...dates: (string | null | undefined)[]): string | null {
  const lock = acSettings().lockDate;
  if (!lock) return null;
  return dates.some((d) => d && d <= lock) ? `Books are closed up to ${lock}. Change the lock date in Accounts settings to edit entries on or before it.` : null;
}

// ── accounts ─────────────────────────────────────────────────────────────────

type AccRow = Omit<Account, "archived"> & { archived: number };
const accRow = (r: AccRow): Account => ({ ...r, archived: !!r.archived });

export const accounts = {
  list(includeArchived = false): Account[] {
    return (acDb().prepare(`SELECT * FROM AcAccount ${includeArchived ? "" : "WHERE archived = 0"} ORDER BY code, name`).all() as AccRow[]).map(accRow);
  },
  get(id: string): Account | null {
    const r = acDb().prepare("SELECT * FROM AcAccount WHERE id = ?").get(id) as AccRow | undefined;
    return r ? accRow(r) : null;
  },
  sys(key: string): Account {
    const g = acDb();
    let r = g.prepare("SELECT * FROM AcAccount WHERE sysKey = ?").get(key) as AccRow | undefined;
    if (!r) { seedAccounts(g); r = g.prepare("SELECT * FROM AcAccount WHERE sysKey = ?").get(key) as AccRow; }
    return accRow(r);
  },
  clean(b: Record<string, unknown>, cur?: Account): { error: string } | { v: Omit<Account, "id" | "sysKey" | "archived" | "createdAt" | "updatedAt"> } {
    const name = str(b.name ?? cur?.name, 120);
    if (!name) return { error: "Give the account a name" };
    const type = (cur?.sysKey ? cur.type : b.type ?? cur?.type) as AcType;
    const t = AC_TYPES.find((x) => x.id === type);
    if (!t) return { error: "Choose the account type" };
    const sub = String(cur?.sysKey ? cur.sub : b.sub ?? cur?.sub ?? t.subs[0].id);
    if (!t.subs.some((s) => s.id === sub)) return { error: "Choose the group" };
    const code = str(b.code ?? cur?.code, 12) || nextCode(type);
    const ob = b.openingBalance === undefined ? cur?.openingBalance ?? 0 : Math.round(Number(b.openingBalance));
    if (!Number.isFinite(ob) || Math.abs(ob) > 1e13) return { error: "Opening balance must be an amount" };
    const pick = (k: "description" | "bankName" | "accountNo" | "ifsc", max: number) => (b[k] === undefined ? cur?.[k] ?? null : opt(b[k], max));
    return { v: { code, name, type, sub, description: pick("description", 300), bankName: pick("bankName", 80), accountNo: pick("accountNo", 40), ifsc: pick("ifsc", 20), openingBalance: ob } };
  },
  create(v: Omit<Account, "id" | "sysKey" | "archived" | "createdAt" | "updatedAt">): Account {
    const id = createId(), t = now();
    acDb().prepare(`INSERT INTO AcAccount (id, code, name, type, sub, description, bankName, accountNo, ifsc, openingBalance, createdAt, updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, v.code, v.name, v.type, v.sub, v.description, v.bankName, v.accountNo, v.ifsc, v.openingBalance, t, t);
    postOpening(id);
    return accounts.get(id)!;
  },
  update(id: string, v: Omit<Account, "id" | "sysKey" | "archived" | "createdAt" | "updatedAt">): Account | null {
    acDb().prepare(`UPDATE AcAccount SET code=?, name=?, type=?, sub=?, description=?, bankName=?, accountNo=?, ifsc=?, openingBalance=?, updatedAt=? WHERE id=?`)
      .run(v.code, v.name, v.type, v.sub, v.description, v.bankName, v.accountNo, v.ifsc, v.openingBalance, now(), id);
    postOpening(id);
    return accounts.get(id);
  },
  setArchived(id: string, on: boolean) { acDb().prepare("UPDATE AcAccount SET archived = ?, updatedAt = ? WHERE id = ?").run(on ? 1 : 0, now(), id); },
  used(id: string): boolean {
    return !!acDb().prepare("SELECT 1 FROM AcLine l JOIN AcJournal j ON j.id = l.journalId WHERE l.accountId = ? AND (j.src IS NULL OR j.src != ?) LIMIT 1").get(id, `open:${id}`);
  },
  remove(id: string) { unpostSrc(`open:${id}`); acDb().prepare("DELETE FROM AcAccount WHERE id = ?").run(id); },
};

function nextCode(type: AcType): string {
  const base = { asset: 1000, liability: 2000, equity: 3000, income: 4000, expense: 6000 }[type];
  const codes = new Set((acDb().prepare("SELECT code FROM AcAccount").all() as { code: string }[]).map((r) => r.code));
  for (let c = base; c < base + 1000; c += 10) if (!codes.has(String(c))) return String(c);
  return String(base + 999);
}

/** Opening balance of an account (debit positive) posted against "Opening balance adjustments" on the books start date. */
function postOpening(accountId: string) {
  const a = accounts.get(accountId);
  if (!a) return;
  if (!a.openingBalance || a.sysKey === "opening") { unpostSrc(`open:${a.id}`); return; }
  const eq = accounts.sys("opening").id, amt = Math.abs(a.openingBalance), dr = a.openingBalance > 0;
  replaceSrc(`open:${a.id}`, { date: acSettings().startDate, kind: "opening", narration: `Opening balance: ${a.name}`, refType: "account", refId: a.id }, [
    { accountId: a.id, debit: dr ? amt : 0, credit: dr ? 0 : amt },
    { accountId: eq, debit: dr ? 0 : amt, credit: dr ? amt : 0 },
  ]);
}
function repostOpenings() { for (const a of accounts.list(true)) if (a.openingBalance) postOpening(a.id); }

// ── journals ─────────────────────────────────────────────────────────────────

export type LineIn = { accountId: string; debit?: number; credit?: number; partyType?: "customer" | "vendor" | null; partyId?: string | null; partyName?: string | null; memo?: string | null };
type JournalIn = { date: string; kind: string; narration?: string | null; number?: string | null; refType?: string | null; refId?: string | null; createdBy?: string | null };

/** Lines must balance and be positive; zero lines are dropped; same-account lines stay separate (they may carry different parties). */
export function checkLines(lines: LineIn[]): string | null {
  const ls = lines.filter((l) => (l.debit ?? 0) || (l.credit ?? 0));
  if (ls.length < 2) return "An entry needs at least two lines";
  for (const l of ls) {
    if ((l.debit ?? 0) < 0 || (l.credit ?? 0) < 0 || !Number.isInteger(l.debit ?? 0) || !Number.isInteger(l.credit ?? 0)) return "Amounts must be positive";
    if ((l.debit ?? 0) && (l.credit ?? 0)) return "A line is either a debit or a credit";
  }
  const dr = ls.reduce((s, l) => s + (l.debit ?? 0), 0), cr = ls.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (dr !== cr) return `Debits (${(dr / 100).toFixed(2)}) and credits (${(cr / 100).toFixed(2)}) must be equal`;
  return null;
}

function insertJournal(src: string | null, j: JournalIn, lines: LineIn[]): string {
  const g = acDb(), id = createId(), t = now();
  const ls = lines.filter((l) => (l.debit ?? 0) || (l.credit ?? 0));
  const err = checkLines(ls);
  if (err) throw new Error(err);
  g.prepare("INSERT INTO AcJournal (id, number, date, kind, src, refType, refId, narration, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, j.number ?? null, j.date, j.kind, src, j.refType ?? null, j.refId ?? null, j.narration ?? null, j.createdBy ?? null, t, t);
  const ins = g.prepare("INSERT INTO AcLine (id, journalId, accountId, debit, credit, partyType, partyId, partyName, memo, position) VALUES (?,?,?,?,?,?,?,?,?,?)");
  ls.forEach((l, i) => ins.run(createId(), id, l.accountId, l.debit ?? 0, l.credit ?? 0, l.partyType ?? null, l.partyId ?? null, l.partyName ?? null, l.memo ?? null, i));
  return id;
}
export function unpostSrc(src: string) {
  const g = acDb();
  const ids = (g.prepare("SELECT id FROM AcJournal WHERE src = ?").all(src) as { id: string }[]).map((r) => r.id);
  for (const id of ids) dropJournal(id);
}
/** Delete a journal; a bank statement line matched to it goes back to "to match". */
function dropJournal(id: string) {
  const g = acDb();
  g.prepare("DELETE FROM AcLine WHERE journalId = ?").run(id);
  g.prepare("DELETE FROM AcJournal WHERE id = ?").run(id);
  g.prepare("UPDATE AcBankLine SET status = 'new', journalId = NULL WHERE journalId = ?").run(id);
}
/** What a journal says (not who or when it was made): two equal keys mean nothing would change. */
function journalKey(j: JournalIn, lines: LineIn[]) {
  const ls = lines.filter((l) => (l.debit ?? 0) || (l.credit ?? 0))
    .map((l) => [l.accountId, l.debit ?? 0, l.credit ?? 0, l.partyType ?? null, l.partyId ?? null, l.partyName ?? null, l.memo ?? null]);
  return JSON.stringify([j.date, j.kind, j.number ?? null, j.refType ?? null, j.refId ?? null, j.narration ?? null, ls]);
}
function storedKey(j: Journal) {
  const ls = acDb().prepare("SELECT * FROM AcLine WHERE journalId = ? ORDER BY position").all(j.id) as LineIn[];
  return journalKey(j, ls);
}
type MatchedLine = { id: string; accountId: string; amount: number };
/** Statement lines matched to a journal stay matched to it while it still moves the same amount on their account. */
function rematch(journalId: string, lines: MatchedLine[]) {
  const g = acDb();
  const net = g.prepare("SELECT COALESCE(SUM(debit - credit),0) n FROM AcLine WHERE journalId = ? AND accountId = ?");
  for (const m of lines) {
    const ok = (net.get(journalId, m.accountId) as { n: number }).n === m.amount;
    g.prepare("UPDATE AcBankLine SET status = ?, journalId = ? WHERE id = ?").run(ok ? "matched" : "new", ok ? journalId : null, m.id);
  }
}
const matchedTo = (journalIds: string[]): MatchedLine[] => journalIds.length
  ? acDb().prepare(`SELECT id, accountId, amount FROM AcBankLine WHERE journalId IN (${journalIds.map(() => "?").join(",")})`).all(...journalIds) as MatchedLine[]
  : [];
/**
 * Rebuild the journal made from one source. Nothing happens when it would come out the same; statement lines
 * matched to it stay matched when the bank side is unchanged. With `lock`, entries on or before the lock date
 * are left alone and false is returned.
 */
export function replaceSrc(src: string, j: JournalIn, lines: LineIn[], opt: { lock?: boolean } = {}): boolean {
  const g = acDb();
  return g.transaction(() => {
    const old = g.prepare("SELECT * FROM AcJournal WHERE src = ?").all(src) as Journal[];
    if (old.length === 1 && storedKey(old[0]) === journalKey(j, lines)) return true;
    if (opt.lock && lockError(j.date, ...old.map((o) => o.date))) return false;
    const matched = matchedTo(old.map((o) => o.id));
    for (const o of old) dropJournal(o.id);
    rematch(insertJournal(src, j, lines), matched);
    return true;
  })();
}
/** Remove what a source posted, unless (with `lock`) it is dated on or before the lock date. */
function unpostSrcOpen(src: string): boolean {
  const old = acDb().prepare("SELECT date FROM AcJournal WHERE src = ?").all(src) as { date: string }[];
  if (lockError(...old.map((o) => o.date))) return false;
  unpostSrc(src);
  return true;
}

export const journals = {
  /** A journal typed in by hand (or a transfer / bank entry made here). */
  createManual(j: JournalIn, lines: LineIn[]): JournalFull {
    const g = acDb();
    const id = g.transaction(() => insertJournal(null, { ...j, number: j.number || nextSeq(j.kind === "transfer" ? "TR" : "JV", j.date) }, lines))();
    return journals.get(id)!;
  },
  updateManual(id: string, j: JournalIn, lines: LineIn[]): JournalFull | null {
    const g = acDb();
    const cur = journals.get(id);
    if (!cur || cur.src) return null;
    g.transaction(() => {
      const err = checkLines(lines);
      if (err) throw new Error(err);
      g.prepare("DELETE FROM AcLine WHERE journalId = ?").run(id);
      g.prepare("UPDATE AcJournal SET date = ?, narration = ?, updatedAt = ? WHERE id = ?").run(j.date, j.narration ?? null, now(), id);
      const ins = g.prepare("INSERT INTO AcLine (id, journalId, accountId, debit, credit, partyType, partyId, partyName, memo, position) VALUES (?,?,?,?,?,?,?,?,?,?)");
      lines.filter((l) => (l.debit ?? 0) || (l.credit ?? 0)).forEach((l, i) => ins.run(createId(), id, l.accountId, l.debit ?? 0, l.credit ?? 0, l.partyType ?? null, l.partyId ?? null, l.partyName ?? null, l.memo ?? null, i));
      rematch(id, matchedTo([id])); // a statement line no longer covered by the entry goes back to "to match"
    })();
    return journals.get(id);
  },
  remove(id: string) { dropJournal(id); },
  get(id: string): JournalFull | null {
    const g = acDb();
    const j = g.prepare("SELECT * FROM AcJournal WHERE id = ?").get(id) as Journal | undefined;
    if (!j) return null;
    const lines = g.prepare(`SELECT l.*, a.name AS accountName, a.code AS accountCode FROM AcLine l JOIN AcAccount a ON a.id = l.accountId
      WHERE l.journalId = ? ORDER BY l.position`).all(id) as JournalFull["lines"];
    return { ...j, lines, total: lines.reduce((s, l) => s + l.debit, 0) };
  },
  list(f: { from?: string; to?: string; kind?: string; q?: string; limit?: number; offset?: number } = {}): { rows: (Journal & { total: number; accounts: string })[]; count: number } {
    const g = acDb();
    const where: string[] = [], args: unknown[] = [];
    if (f.from) { where.push("j.date >= ?"); args.push(f.from); }
    if (f.to) { where.push("j.date <= ?"); args.push(f.to); }
    if (f.kind) { where.push("j.kind = ?"); args.push(f.kind); }
    if (f.q) { where.push("(j.narration LIKE ? OR j.number LIKE ? OR EXISTS (SELECT 1 FROM AcLine x WHERE x.journalId = j.id AND x.partyName LIKE ?))"); const q = `%${f.q}%`; args.push(q, q, q); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const count = (g.prepare(`SELECT COUNT(*) c FROM AcJournal j ${w}`).get(...args) as { c: number }).c;
    const rows = g.prepare(`SELECT j.*, (SELECT SUM(debit) FROM AcLine WHERE journalId = j.id) AS total,
      (SELECT GROUP_CONCAT(name, ' · ') FROM (SELECT DISTINCT a.name FROM AcLine l JOIN AcAccount a ON a.id = l.accountId WHERE l.journalId = j.id)) AS accounts
      FROM AcJournal j ${w} ORDER BY j.date DESC, j.createdAt DESC LIMIT ? OFFSET ?`).all(...args, Math.min(f.limit ?? 50, 500), f.offset ?? 0) as (Journal & { total: number; accounts: string })[];
    return { rows, count };
  },
};

// ── vendors ──────────────────────────────────────────────────────────────────

type VendorRow = Omit<Vendor, "archived"> & { archived: number };
const vendorRow = (r: VendorRow): Vendor => ({ ...r, archived: !!r.archived });

export const vendors = {
  list(q = ""): (Vendor & { payable: number; billCount: number })[] {
    const rows = acDb().prepare(`SELECT v.*, (SELECT COALESCE(SUM(total - paid),0) FROM AcBill b WHERE b.vendorId = v.id AND b.status IN ('open','partial')) AS payable,
      (SELECT COUNT(*) FROM AcBill b WHERE b.vendorId = v.id AND b.status != 'void') AS billCount FROM AcVendor v ORDER BY v.name COLLATE NOCASE`).all() as (VendorRow & { payable: number; billCount: number })[];
    const t = q.trim().toLowerCase();
    return rows.map((r) => ({ ...vendorRow(r), payable: r.payable, billCount: r.billCount }))
      .filter((v) => !t || [v.name, v.gstin, v.pan, v.phone, v.email].some((x) => (x ?? "").toLowerCase().includes(t)));
  },
  get(id: string): Vendor | null {
    const r = acDb().prepare("SELECT * FROM AcVendor WHERE id = ?").get(id) as VendorRow | undefined;
    return r ? vendorRow(r) : null;
  },
  findByName(name: string): Vendor | null {
    const r = acDb().prepare("SELECT * FROM AcVendor WHERE name = ? COLLATE NOCASE").get(name.trim()) as VendorRow | undefined;
    return r ? vendorRow(r) : null;
  },
  clean(b: Record<string, unknown>, cur?: Vendor): { error: string } | { v: Omit<Vendor, "id" | "archived" | "createdAt" | "updatedAt"> } {
    const g = <K extends keyof Vendor>(k: K, max: number) => (b[k] === undefined ? (cur?.[k] as string | null) ?? null : opt(b[k], max));
    const name = str(b.name ?? cur?.name, 160);
    if (!name) return { error: "Vendor name is required" };
    const gstin = (g("gstin", 15) ?? "")?.toUpperCase() || null;
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) return { error: "GSTIN should be 15 characters" };
    const pan = (g("pan", 10) ?? (gstin ? gstin.slice(2, 12) : ""))?.toUpperCase() || null;
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return { error: "PAN should look like ABCDE1234F" };
    const tdsSection = g("tdsSection", 12);
    if (tdsSection && !TDS_SECTIONS.some((s) => s.id === tdsSection)) return { error: "Unknown TDS section" };
    const tdsRate = b.tdsRate === undefined ? cur?.tdsRate ?? (TDS_SECTIONS.find((s) => s.id === tdsSection)?.rate ?? 0) : Number(b.tdsRate);
    if (!Number.isFinite(tdsRate) || tdsRate < 0 || tdsRate > 30) return { error: "TDS rate must be between 0 and 30%" };
    return { v: {
      name, gstin, pan, state: g("state", 2) || (gstin ? stateFromGstin(gstin) : null), email: g("email", 160), phone: g("phone", 40), address: g("address", 500),
      tdsSection: tdsSection || null, tdsRate: tdsSection ? tdsRate : 0, contactId: g("contactId", 40), companyId: g("companyId", 40),
    } };
  },
  create(v: Omit<Vendor, "id" | "archived" | "createdAt" | "updatedAt">): Vendor {
    const id = createId(), t = now();
    acDb().prepare(`INSERT INTO AcVendor (id, name, gstin, pan, state, email, phone, address, tdsSection, tdsRate, contactId, companyId, createdAt, updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, v.name, v.gstin, v.pan, v.state, v.email, v.phone, v.address, v.tdsSection, v.tdsRate, v.contactId, v.companyId, t, t);
    return vendors.get(id)!;
  },
  update(id: string, v: Omit<Vendor, "id" | "archived" | "createdAt" | "updatedAt">): Vendor | null {
    acDb().prepare(`UPDATE AcVendor SET name=?, gstin=?, pan=?, state=?, email=?, phone=?, address=?, tdsSection=?, tdsRate=?, contactId=?, companyId=?, updatedAt=? WHERE id=?`)
      .run(v.name, v.gstin, v.pan, v.state, v.email, v.phone, v.address, v.tdsSection, v.tdsRate, v.contactId, v.companyId, now(), id);
    // Their name on ledger lines follows
    acDb().prepare("UPDATE AcLine SET partyName = ? WHERE partyType = 'vendor' AND partyId = ?").run(v.name, id);
    acDb().prepare("UPDATE AcBill SET vendorName = ? WHERE vendorId = ?").run(v.name, id);
    return vendors.get(id);
  },
  setArchived(id: string, on: boolean) { acDb().prepare("UPDATE AcVendor SET archived = ?, updatedAt = ? WHERE id = ?").run(on ? 1 : 0, now(), id); },
  remove(id: string): string | null {
    if (acDb().prepare("SELECT 1 FROM AcBill WHERE vendorId = ? LIMIT 1").get(id)) return "This vendor has bills. Archive them instead.";
    acDb().prepare("DELETE FROM AcVendor WHERE id = ?").run(id);
    return null;
  },
};

// ── bills & expenses ─────────────────────────────────────────────────────────

type BillRow = Omit<Bill, "items" | "claimItc" | "attachments"> & { items: string; claimItc: number; attachments: string };
const billRow = (r: BillRow): Bill => ({ ...r, items: JSON.parse(r.items || "[]"), claimItc: !!r.claimItc, attachments: JSON.parse(r.attachments || "[]") });

export type BillInput = {
  kind: BillKind; vendorId: string | null; vendorName: string; vendorGstin: string | null; billNo: string | null; date: string; dueDate: string | null;
  placeOfSupply: string | null; items: BillItem[]; claimItc: boolean; tdsSection: string | null; tdsRate: number;
  paidFromAccountId: string | null; notes: string | null;
};

/** GST on a purchase: our state vs where it was supplied (the vendor's state when not given). */
export function billTotals(v: Pick<BillInput, "items" | "placeOfSupply" | "vendorGstin">) {
  const seller = settings.get("inv.state") || stateFromGstin(settings.get("inv.gstin") ?? "");
  const pos = v.placeOfSupply || stateFromGstin(v.vendorGstin) || seller;
  const mode = taxMode(seller, pos, true);
  let taxable = 0, cgst = 0, sgst = 0, igst = 0;
  const lines = v.items.map((it) => {
    const tax = Math.round((it.amount * it.gstRate) / 100);
    const c = mode === "intra" ? Math.floor(tax / 2) : 0, s = mode === "intra" ? tax - c : 0, i = mode === "inter" ? tax : 0;
    taxable += it.amount; cgst += c; sgst += s; igst += i;
    return { ...it, cgst: c, sgst: s, igst: i };
  });
  return { mode, lines, taxable, cgst, sgst, igst, total: taxable + cgst + sgst + igst };
}
/** TDS to hold back on a bill: the rate on the amount before GST. */
export const tdsFor = (b: Pick<Bill, "taxable" | "tdsRate">) => Math.round((b.taxable * (b.tdsRate || 0)) / 100);

/** What an expense can be paid from: bank, cash or card, an owner (equity) account, or a liability such as staff reimbursements. */
export const canPayFrom = (a: Pick<Account, "type" | "sub" | "sysKey" | "archived"> | null | undefined) => !!a && !a.archived && a.sysKey !== "opening"
  && (MONEY_SUBS.includes(a.sub) || a.type === "equity" || (a.type === "liability" && !["payable", "tax"].includes(a.sub)));

export function cleanBill(b: Record<string, unknown>, role: "accountant" | "staff" | "viewer" = "accountant"): { error: string } | { v: BillInput } {
  const kind: BillKind = b.kind === "bill" ? "bill" : "expense";
  const vendorId = opt(b.vendorId, 40);
  const ven = vendorId ? vendors.get(vendorId) : null;
  if (vendorId && !ven) return { error: "Vendor not found" };
  const vendorName = ven?.name ?? str(b.vendorName, 160);
  if (kind === "bill" && !vendorName) return { error: "Choose the vendor" };
  if (!isDate(b.date)) return { error: "Enter the date" };
  const dueDate = b.dueDate ? (isDate(b.dueDate) ? b.dueDate : "bad") : null;
  if (dueDate === "bad") return { error: "Invalid due date" };
  if (dueDate && dueDate < b.date) return { error: "Due date can't be before the bill date" };
  const raw = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
  const items: BillItem[] = [];
  for (const it of raw.slice(0, 50)) {
    const amount = Math.round(Number(it?.amount));
    const description = str(it?.description, 300);
    if (!amount && !description) continue;
    if (!Number.isFinite(amount) || amount <= 0) return { error: "Each line needs an amount" };
    const acc = accounts.get(String(it?.accountId ?? ""));
    if (!acc || acc.archived) return { error: "Choose what each line was for (the expense account)" };
    if (["receivable", "payable", "bank", "cash", "credit_card", "tax"].includes(acc.sub) || acc.type === "income" || acc.type === "equity") return { error: `“${acc.name}” can't be used on a bill line` };
    if (role === "staff" && acc.type !== "expense") return { error: `Pick an expense account for each line (not “${acc.name}”)` };
    const gstRate = Number(it?.gstRate ?? 0);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 28) return { error: "GST must be between 0 and 28%" };
    items.push({ description, accountId: acc.id, amount, gstRate });
  }
  if (!items.length) return { error: "Add at least one line with an amount" };
  const vendorGstin = (ven?.gstin ?? opt(b.vendorGstin, 15))?.toUpperCase() || null;
  if (vendorGstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(vendorGstin)) return { error: "Vendor GSTIN should be 15 characters" };
  const tdsSection = opt(b.tdsSection, 12);
  if (tdsSection && !TDS_SECTIONS.some((s) => s.id === tdsSection)) return { error: "Unknown TDS section" };
  const tdsRate = tdsSection ? Number(b.tdsRate ?? TDS_SECTIONS.find((s) => s.id === tdsSection)?.rate ?? 0) : 0;
  if (!Number.isFinite(tdsRate) || tdsRate < 0 || tdsRate > 30) return { error: "TDS rate must be between 0 and 30%" };
  const paidFromAccountId = kind === "expense" ? opt(b.paidFromAccountId, 40) : null;
  if (kind === "expense") {
    const pa = paidFromAccountId ? accounts.get(paidFromAccountId) : null;
    if (!canPayFrom(pa)) return { error: "Choose what it was paid from (cash, bank, or an owner/card account)" };
  }
  return { v: {
    kind, vendorId: ven?.id ?? null, vendorName: vendorName || "Expense", vendorGstin, billNo: opt(b.billNo, 60), date: b.date as string,
    dueDate: kind === "bill" ? dueDate : null, placeOfSupply: opt(b.placeOfSupply, 2), items, claimItc: b.claimItc !== false && !!vendorGstin,
    tdsSection, tdsRate, paidFromAccountId, notes: opt(b.notes, 2000),
  } };
}

function billJournal(bill: Bill) {
  const t = billTotals(bill);
  const party = { partyType: "vendor" as const, partyId: bill.vendorId, partyName: bill.vendorName };
  const lines: LineIn[] = [];
  // Expense lines carry the GST too when the credit isn't claimed
  for (const l of t.lines) lines.push({ accountId: l.accountId, debit: l.amount + (bill.claimItc ? 0 : l.cgst + l.sgst + l.igst), memo: l.description || null });
  if (bill.claimItc) {
    lines.push({ accountId: accounts.sys("in_cgst").id, debit: t.cgst }, { accountId: accounts.sys("in_sgst").id, debit: t.sgst }, { accountId: accounts.sys("in_igst").id, debit: t.igst });
  }
  lines.push({ accountId: accounts.sys("ap").id, credit: t.total, ...party });
  replaceSrc(`bill:${bill.id}`, {
    date: bill.date, kind: bill.kind, number: bill.billNo ? `${bill.number} · ${bill.billNo}` : bill.number, refType: "bill", refId: bill.id,
    narration: `${bill.kind === "expense" ? "Expense" : "Bill"}: ${bill.vendorName}${bill.items[0]?.description ? ` · ${bill.items[0].description}` : ""}`, createdBy: bill.createdBy,
  }, lines);
}
function paymentJournal(bill: Bill, p: BillPayment) {
  const party = { partyType: "vendor" as const, partyId: bill.vendorId, partyName: bill.vendorName };
  replaceSrc(`billpay:${p.id}`, { date: p.date, kind: "payment", number: bill.number, refType: "bill", refId: bill.id, narration: `Paid ${bill.vendorName}${p.reference ? ` · ${p.reference}` : ""}` }, [
    { accountId: accounts.sys("ap").id, debit: p.amount + p.tds, ...party },
    { accountId: p.accountId, credit: p.amount },
    { accountId: accounts.sys("tds_pay").id, credit: p.tds, ...party, memo: p.tds ? `TDS ${bill.tdsSection ?? ""}`.trim() : null },
  ]);
}

function refreshBill(id: string) {
  const g = acDb();
  const b = bills.get(id);
  if (!b || b.status === "void") return;
  const paid = (g.prepare("SELECT COALESCE(SUM(amount + tds),0) s FROM AcBillPayment WHERE billId = ?").get(id) as { s: number }).s;
  const status: BillStatus = paid >= b.total ? "paid" : paid > 0 ? "partial" : "open";
  g.prepare("UPDATE AcBill SET paid = ?, status = ?, updatedAt = ? WHERE id = ?").run(paid, status, now(), id);
}

export const bills = {
  get(id: string): BillFull | null {
    const g = acDb();
    const r = g.prepare("SELECT * FROM AcBill WHERE id = ?").get(id) as BillRow | undefined;
    if (!r) return null;
    const b = billRow(r);
    const payments = g.prepare(`SELECT p.*, a.name AS accountName FROM AcBillPayment p LEFT JOIN AcAccount a ON a.id = p.accountId WHERE p.billId = ? ORDER BY p.date, p.createdAt`).all(id) as BillFull["payments"];
    const due = b.status === "void" ? 0 : Math.max(0, b.total - b.paid);
    return { ...b, payments, due, overdue: due > 0 && !!b.dueDate && b.dueDate < acToday() };
  },
  list(f: { kind?: string; status?: string; vendorId?: string; from?: string; to?: string; q?: string; createdBy?: string; limit?: number } = {}): (Bill & { due: number; overdue: boolean })[] {
    const where: string[] = [], args: unknown[] = [];
    if (f.kind) { where.push("kind = ?"); args.push(f.kind); }
    if (f.vendorId) { where.push("vendorId = ?"); args.push(f.vendorId); }
    if (f.from) { where.push("date >= ?"); args.push(f.from); }
    if (f.to) { where.push("date <= ?"); args.push(f.to); }
    if (f.createdBy) { where.push("createdBy = ?"); args.push(f.createdBy); }
    if (f.status === "unpaid") where.push("status IN ('open','partial')");
    else if (f.status === "overdue") { where.push("status IN ('open','partial') AND dueDate IS NOT NULL AND dueDate < ?"); args.push(acToday()); }
    else if (f.status) { where.push("status = ?"); args.push(f.status); }
    if (f.q) { where.push("(vendorName LIKE ? OR billNo LIKE ? OR number LIKE ? OR notes LIKE ? OR items LIKE ?)"); const q = `%${f.q}%`; args.push(q, q, q, q, q); }
    const rows = acDb().prepare(`SELECT * FROM AcBill ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY date DESC, createdAt DESC LIMIT ?`).all(...args, Math.min(f.limit ?? 500, 2000)) as BillRow[];
    const today = acToday();
    return rows.map(billRow).map((b) => { const due = b.status === "void" ? 0 : Math.max(0, b.total - b.paid); return { ...b, due, overdue: due > 0 && !!b.dueDate && b.dueDate < today }; });
  },
  create(v: BillInput, userId: string | null): BillFull {
    const g = acDb();
    const id = createId(), t = now(), tot = billTotals(v);
    g.transaction(() => {
      const number = nextSeq(v.kind === "expense" ? "EXP" : "BILL", v.date);
      g.prepare(`INSERT INTO AcBill (id, kind, number, vendorId, vendorName, vendorGstin, billNo, date, dueDate, placeOfSupply, taxMode, items, taxable, cgst, sgst, igst, total,
        claimItc, tdsSection, tdsRate, paidFromAccountId, notes, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, v.kind, number, v.vendorId, v.vendorName, v.vendorGstin, v.billNo, v.date, v.dueDate, v.placeOfSupply, tot.mode, JSON.stringify(v.items),
        tot.taxable, tot.cgst, tot.sgst, tot.igst, tot.total, v.claimItc ? 1 : 0, v.tdsSection, v.tdsRate, v.paidFromAccountId, v.notes, userId, t, t);
      const b = bills.get(id)!;
      billJournal(b);
      // An expense is paid on the spot from the account chosen
      if (v.kind === "expense" && v.paidFromAccountId) addPaymentRow(b, { date: v.date, accountId: v.paidFromAccountId, amount: b.total - tdsFor(b), tds: tdsFor(b), reference: null });
    })();
    return bills.get(id)!;
  },
  update(id: string, v: BillInput): BillFull | string {
    const g = acDb();
    const cur = bills.get(id);
    if (!cur) return "Not found";
    if (cur.status === "void") return "This bill is void";
    const tot = billTotals(v);
    const auto = cur.kind === "expense" && cur.payments.length <= 1;
    if (!auto && tot.total < cur.paid) return "The new total is less than what's already been paid. Remove a payment first.";
    g.transaction(() => {
      g.prepare(`UPDATE AcBill SET vendorId=?, vendorName=?, vendorGstin=?, billNo=?, date=?, dueDate=?, placeOfSupply=?, taxMode=?, items=?, taxable=?, cgst=?, sgst=?, igst=?, total=?,
        claimItc=?, tdsSection=?, tdsRate=?, paidFromAccountId=?, notes=?, updatedAt=? WHERE id=?`).run(
        v.vendorId, v.vendorName, v.vendorGstin, v.billNo, v.date, v.dueDate, v.placeOfSupply, tot.mode, JSON.stringify(v.items), tot.taxable, tot.cgst, tot.sgst, tot.igst, tot.total,
        v.claimItc ? 1 : 0, v.tdsSection, v.tdsRate, v.paidFromAccountId, v.notes, now(), id);
      const b = bills.get(id)!;
      billJournal(b);
      if (auto && v.paidFromAccountId) {
        // The on-the-spot payment of an expense follows its edits (same payment, so a bank match survives unchanged amounts)
        const p = cur.payments[0], pay = { date: v.date, accountId: v.paidFromAccountId, amount: b.total - tdsFor(b), tds: tdsFor(b), reference: p?.reference ?? null };
        if (p) {
          g.prepare("UPDATE AcBillPayment SET date = ?, accountId = ?, amount = ?, tds = ? WHERE id = ?").run(pay.date, pay.accountId, pay.amount, pay.tds, p.id);
          paymentJournal(b, { ...p, ...pay });
          refreshBill(id);
        } else addPaymentRow(b, pay);
      } else {
        for (const p of b.payments) paymentJournal(b, p); // a new vendor (or TDS section) follows onto its payments
        refreshBill(id);
      }
    })();
    return bills.get(id)!;
  },
  void(id: string): string | null {
    const b = bills.get(id);
    if (!b) return "Not found";
    if (b.kind === "bill" && b.payments.length) return "Remove its payments first.";
    const g = acDb();
    g.transaction(() => {
      for (const p of b.payments) { unpostSrc(`billpay:${p.id}`); g.prepare("DELETE FROM AcBillPayment WHERE id = ?").run(p.id); }
      unpostSrc(`bill:${id}`);
      g.prepare("UPDATE AcBill SET status = 'void', paid = 0, updatedAt = ? WHERE id = ?").run(now(), id);
    })();
    return null;
  },
  remove(id: string) {
    const g = acDb();
    const b = bills.get(id);
    if (!b) return;
    g.transaction(() => {
      for (const p of b.payments) unpostSrc(`billpay:${p.id}`);
      unpostSrc(`bill:${id}`);
      g.prepare("DELETE FROM AcBillPayment WHERE billId = ?").run(id);
      g.prepare("DELETE FROM AcBill WHERE id = ?").run(id);
    })();
  },
  addPayment(id: string, p: { date: string; accountId: string; amount: number; tds: number; reference: string | null }): (BillFull & { paymentId: string }) | string {
    const b = bills.get(id);
    if (!b) return "Not found";
    if (b.status === "void") return "This bill is void";
    if (p.amount + p.tds > b.due) return "That's more than what's due on this bill";
    const paymentId = acDb().transaction(() => addPaymentRow(b, p))();
    return { ...bills.get(id)!, paymentId };
  },
  /** A payment of this bill is matched to a bank statement line (reconciled). */
  reconciled(id: string): boolean {
    return !!acDb().prepare(`SELECT 1 FROM AcBillPayment p JOIN AcJournal j ON j.src = 'billpay:' || p.id JOIN AcBankLine b ON b.journalId = j.id WHERE p.billId = ? LIMIT 1`).get(id);
  },
  removePayment(id: string, paymentId: string): BillFull | string {
    const b = bills.get(id);
    if (!b?.payments.some((p) => p.id === paymentId)) return "Payment not found";
    acDb().transaction(() => { unpostSrc(`billpay:${paymentId}`); acDb().prepare("DELETE FROM AcBillPayment WHERE id = ?").run(paymentId); refreshBill(id); })();
    return bills.get(id)!;
  },
  setAttachments(id: string, list: Bill["attachments"]) { acDb().prepare("UPDATE AcBill SET attachments = ?, updatedAt = ? WHERE id = ?").run(JSON.stringify(list), now(), id); },
  /** Add a file to the list read fresh in one transaction (parallel uploads don't overwrite each other); false when full. */
  addAttachment(id: string, f: Bill["attachments"][number], max: number): boolean {
    return acDb().transaction(() => {
      const cur = bills.get(id);
      if (!cur || cur.attachments.length >= max) return false;
      bills.setAttachments(id, [...cur.attachments, f]);
      return true;
    })();
  },
  removeAttachment(id: string, fileId: string) {
    acDb().transaction(() => { const cur = bills.get(id); if (cur) bills.setAttachments(id, cur.attachments.filter((a) => a.id !== fileId)); })();
  },
};

function addPaymentRow(b: Bill, p: { date: string; accountId: string; amount: number; tds: number; reference: string | null }): string {
  const pay: BillPayment = { id: createId(), billId: b.id, date: p.date, accountId: p.accountId, amount: p.amount, tds: p.tds, reference: p.reference, createdAt: now() };
  acDb().prepare("INSERT INTO AcBillPayment (id, billId, date, accountId, amount, tds, reference, createdAt) VALUES (?,?,?,?,?,?,?,?)")
    .run(pay.id, b.id, pay.date, pay.accountId, pay.amount, pay.tds, pay.reference, pay.createdAt);
  paymentJournal(b, pay);
  refreshBill(b.id);
  return pay.id;
}

// ── sales from Invoicing ─────────────────────────────────────────────────────

type InvSync = {
  id: string; number: string; status: string; updatedAt: string; issueDate: string; customerName: string; contactId: string | null; companyId: string | null;
  taxable: number; cgst: number; sgst: number; igst: number; total: number; opening: number;
};
type PaySync = { id: string; invoiceId: string; amount: number; paidOn: string; method: string | null; reference: string | null; tds: number; accountId: string | null };

let lastStamp = "";
/** Make the next syncSales run in full (after a write that was rolled back). */
export const resetSalesSync = () => { lastStamp = ""; };
/**
 * Copy issued invoices and their payments from Invoicing into the books. Cheap when nothing changed
 * (one signature per invoice), so it runs before every Accounts screen loads and once a minute.
 * The invoice and each payment are separate journals, rebuilt only when they themselves change, so a
 * payment matched to a bank statement line stays matched. Entries on or before the lock date are left
 * as they are; their changes come through once the lock date is moved back.
 */
export function syncSales(force = false) {
  const g = acDb();
  try { getInvoice("__none__"); } catch { return; } // makes sure Invoicing's tables (and their newer columns) exist
  // Nothing changed in Invoicing since last time (any edit or payment moves updatedAt): skip
  const st = g.prepare("SELECT COUNT(*) n, MAX(updatedAt) u FROM Invoice WHERE type = 'invoice'").get() as { n: number; u: string | null };
  const stamp = `${st.n}|${st.u}|${acSettings().lockDate}`;
  if (!force && stamp === lastStamp) return;
  const rows = g.prepare(`SELECT id, number, status, updatedAt, issueDate, customerName, contactId, companyId, taxable, cgst, sgst, igst, total, COALESCE(opening, 0) AS opening FROM Invoice WHERE type = 'invoice'`).all() as InvSync[];
  // Range instead of LIKE so the primary key / src index is used
  const seen = new Map((g.prepare("SELECT ref, sig FROM AcSync WHERE ref >= 'inv' AND ref < 'inw'").all() as { ref: string; sig: string }[]).map((r) => [r.ref, r.sig]));
  const deposit = acSettings().depositAccountId || "";
  const outer = (r: InvSync) => `${r.updatedAt}|${r.status}`;
  const changed = rows.filter((r) => seen.get(`inv:${r.id}`) !== outer(r));
  const ids = new Set(rows.map((r) => r.id));
  const gone = [...seen.keys()].filter((k) => k.startsWith("inv:") && !ids.has(k.slice(4)));
  // Entries whose invoice or payment is gone, even if their sync record was cleared
  const orphans = (g.prepare(`SELECT DISTINCT src FROM AcJournal WHERE (src >= 'inv:' AND src < 'inv;' AND substr(src, 5) NOT IN (SELECT id FROM Invoice))
    OR (src >= 'invpay:' AND src < 'invpay;' AND substr(src, 8) NOT IN (SELECT id FROM InvoicePayment))`).all() as { src: string }[]).map((r) => r.src);
  if (!changed.length && !gone.length && !orphans.length) { lastStamp = stamp; return; }
  const pays = g.prepare("SELECT id, invoiceId, amount, paidOn, method, reference, tds, accountId FROM InvoicePayment WHERE invoiceId = ?");
  // Where a payment already in the books went: it stays there when the default deposit account changes
  const postedInto = g.prepare("SELECT l.accountId FROM AcLine l JOIN AcJournal j ON j.id = l.journalId WHERE j.src = ? AND l.debit > 0 ORDER BY l.position LIMIT 1");
  const cash = accounts.sys("cash").id, bank = deposit && accounts.get(deposit) ? deposit : accounts.sys("bank").id;
  const setSig = g.prepare("INSERT INTO AcSync (ref, sig) VALUES (?, ?) ON CONFLICT(ref) DO UPDATE SET sig = excluded.sig");
  const dropSig = g.prepare("DELETE FROM AcSync WHERE ref = ?");
  /** Remove an invoice and its payments from the books; false when some of it is locked. */
  const dropAll = (invId: string) => {
    let ok = unpostSrcOpen(`inv:${invId}`);
    if (ok) dropSig.run(`invj:${invId}`);
    for (const k of [...seen.keys()].filter((k) => k.startsWith(`invpay:${invId}:`))) {
      if (unpostSrcOpen(`invpay:${k.split(":")[2]}`)) dropSig.run(k); else ok = false;
    }
    return ok;
  };
  g.transaction(() => {
    for (const ref of gone) if (dropAll(ref.slice(4))) dropSig.run(ref);
    for (const src of orphans) if (unpostSrcOpen(src) && src.startsWith("inv:")) dropSig.run(`invj:${src.slice(4)}`);
    for (const r of changed) {
      if (r.status === "draft" || r.status === "cancelled" || r.total <= 0) { if (dropAll(r.id)) setSig.run(`inv:${r.id}`, outer(r)); continue; }
      let held = false;
      const party = { partyType: "customer" as const, partyId: r.companyId || r.contactId, partyName: r.customerName };
      const jsig = [r.number, r.issueDate, r.customerName, party.partyId, r.taxable, r.cgst, r.sgst, r.igst, r.total, r.opening].join("|");
      if (seen.get(`invj:${r.id}`) !== jsig) {
        const tax = r.cgst + r.sgst + r.igst, diff = r.total - r.taxable - tax;
        const ok = r.opening
          // Carried over unpaid from the old books: what they owe, against opening balances (not this year's sales)
          ? replaceSrc(`inv:${r.id}`, { date: r.issueDate, kind: "opening", number: r.number, refType: "invoice", refId: r.id, narration: `Opening balance: ${r.customerName} · ${r.number}` }, [
            { accountId: accounts.sys("ar").id, debit: r.total, ...party },
            { accountId: accounts.sys("opening").id, credit: r.total },
          ], { lock: true })
          : replaceSrc(`inv:${r.id}`, { date: r.issueDate, kind: "invoice", number: r.number, refType: "invoice", refId: r.id, narration: `Invoice to ${r.customerName}` }, [
            { accountId: accounts.sys("ar").id, debit: r.total, ...party },
            { accountId: accounts.sys("sales").id, credit: r.taxable },
            { accountId: accounts.sys("out_cgst").id, credit: r.cgst },
            { accountId: accounts.sys("out_sgst").id, credit: r.sgst },
            { accountId: accounts.sys("out_igst").id, credit: r.igst },
            { accountId: accounts.sys("roundoff").id, credit: Math.max(0, diff), debit: Math.max(0, -diff) },
          ], { lock: true });
        if (ok) setSig.run(`invj:${r.id}`, jsig); else held = true;
      }
      const list = pays.all(r.id) as PaySync[];
      const live = new Set(list.map((p) => `invpay:${r.id}:${p.id}`));
      for (const k of [...seen.keys()].filter((k) => k.startsWith(`invpay:${r.id}:`) && !live.has(k))) {
        if (unpostSrcOpen(`invpay:${k.split(":")[2]}`)) dropSig.run(k); else held = true;
      }
      for (const p of list) {
        const before = (postedInto.get(`invpay:${p.id}`) as { accountId: string } | undefined)?.accountId;
        const into = p.accountId && accounts.get(p.accountId) ? p.accountId : before && accounts.get(before) ? before : /cash/i.test(p.method ?? "") ? cash : bank;
        const psig = [into, p.amount, p.tds, p.paidOn, r.customerName, party.partyId].join("|");
        if (seen.get(`invpay:${r.id}:${p.id}`) === psig) continue;
        const ok = replaceSrc(`invpay:${p.id}`, { date: p.paidOn, kind: "receipt", number: r.number, refType: "invoice", refId: r.id,
          narration: `Received from ${r.customerName}${p.method ? ` · ${p.method}` : ""}${p.reference ? ` · ${p.reference}` : ""}` }, [
          { accountId: into, debit: p.amount },
          { accountId: accounts.sys("tds_recv").id, debit: p.tds || 0, ...party, memo: p.tds ? "TDS deducted by customer" : null },
          { accountId: accounts.sys("ar").id, credit: p.amount + (p.tds || 0), ...party },
        ], { lock: true });
        if (ok) setSig.run(`invpay:${r.id}:${p.id}`, psig); else held = true;
      }
      if (!held) setSig.run(`inv:${r.id}`, outer(r));
    }
  })();
  lastStamp = stamp; // only once the books are written: a failed run is tried again next time
}

/** Balance of one account (debit minus credit) up to a date. */
export function accountBalance(accountId: string, asOf?: string): number {
  const r = acDb().prepare(`SELECT COALESCE(SUM(l.debit - l.credit),0) b FROM AcLine l JOIN AcJournal j ON j.id = l.journalId WHERE l.accountId = ? ${asOf ? "AND j.date <= ?" : ""}`)
    .get(...(asOf ? [accountId, asOf] : [accountId])) as { b: number };
  return r.b;
}
