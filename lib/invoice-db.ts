/**
 * DBS Easy Invoice: storage and business rules.
 * Own tables (created on first use). Customers are linked by contactId / companyId / leadId, never copied
 * into other modules; the customer fields here are a snapshot printed on the document.
 * Money is whole paise (see lib/gst.ts).
 */
import { defaultBranchId, getBranch } from "@/lib/branches";
import { addDays, businessToday } from "@/lib/business-date";
import crypto from "crypto";
import { createId } from "@paralleldrive/cuid2";
import { getDb, settings } from "@/lib/db";
import { checkInvoice } from "@/lib/invoice-compliance";
import { calcDoc, financialYear, taxMode, stateFromGstin, validGstin, type ItemInput, type TaxMode } from "@/lib/gst";
import { isEstimate, type DocType } from "@/lib/invoice-types";

export type { DocType };
export type InvoiceStatus = "draft" | "sent" | "partial" | "paid" | "cancelled" | "accepted" | "rejected";

export interface Seller {
  name: string; address: string; gstin: string; state: string; phone: string; email: string; pan: string;
  bankName: string; accountName: string; accountNo: string; ifsc: string; upi: string; registered: boolean;
  /** Authorised signatory printed under the signature */
  signatory?: string; designation?: string;
  /** Aggregate turnover above ₹5 crore: 6-digit HSN/SAC on every invoice */
  bigTurnover?: boolean;
  /** E-invoicing applies: B2B invoices need an IRN from the IRP */
  einvoice?: boolean;
  /** A branch's own stamp / signature image (data: URL), printed instead of the business one */
  stamp?: string;
  /** Which branch issued it */
  branch?: string;
  /** From the branch: a line under the name, the website, bank branch, a closing line, the review link and an uploaded UPI QR */
  tagline?: string; website?: string; bankBranch?: string; footer?: string; reviewUrl?: string; upiQr?: string;
  /** What the business's uploaded UPI QR code says (upi://pay?pa=…): its payee details make the Pay with UPI link */
  upiQrLink?: string;
}

/** The business details, with a branch's own ones on top (Settings → Branches → Receipts and invoices). */
export function sellerFor(branchId?: string | null): Seller {
  const base = getSeller();
  const b = branchId ? getBranch(branchId) : null;
  if (!b) return base;
  const x = b.details;
  const pick = (v: string | undefined, d: string) => (v && v.trim() ? v.trim() : d);
  return {
    ...base, branch: b.name,
    name: pick(x.displayName, base.name), address: pick(x.address, base.address), phone: pick(x.phone, base.phone), email: pick(x.email, base.email),
    gstin: pick(x.gstin, base.gstin), bankName: pick(x.bankName, base.bankName), accountNo: pick(x.accountNo, base.accountNo), ifsc: pick(x.ifsc, base.ifsc),
    // The branch's own account is in the branch's name
    accountName: x.accountNo?.trim() ? pick(x.displayName, base.accountName || base.name) : base.accountName,
    upi: pick(x.upi, base.upi), ...(x.stamp ? { stamp: x.stamp } : {}),
    // A branch with its own UPI ID or QR is paid there, not through the business QR
    upiQrLink: x.upi?.trim() || x.upiQr ? undefined : base.upiQrLink,
    tagline: x.tagline?.trim() || undefined, website: x.website?.trim() || undefined, bankBranch: x.bankBranch?.trim() || undefined,
    footer: x.footer?.trim() || undefined, reviewUrl: x.reviewUrl?.trim() || undefined, upiQr: x.upiQr || undefined,
  };
}

export interface InvoiceItemRow {
  id: string; invoiceId: string; position: number; description: string; hsn: string | null; qty: number;
  unit: string | null; rate: number; discountPct: number; gstRate: number;
}

export interface PaymentRow {
  id: string; invoiceId: string; amount: number; paidOn: string; method: string | null; reference: string | null; note: string | null; createdAt: string;
  /** TDS the customer deducted (counts towards settling the invoice) */
  tds: number;
  /** Accounts: the bank/cash account it went into (null = by method) */
  accountId: string | null;
  /** Set when this is an advance (receipt voucher) adjusted against the invoice: no new money came in */
  receiptId: string | null;
}

export interface InvoiceRow {
  id: string; type: DocType; number: string; status: InvoiceStatus;
  contactId: string | null; companyId: string | null; leadId: string | null;
  customerName: string; customerGstin: string | null; customerAddress: string | null; customerPhone: string | null; customerEmail: string | null;
  placeOfSupply: string | null; taxMode: TaxMode; issueDate: string; dueDate: string | null;
  notes: string | null; terms: string | null; seller: Seller;
  subtotal: number; discount: number; taxable: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number; paid: number;
  publicToken: string; convertedToId: string | null; convertedFromId: string | null;
  sentAt: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
  /** Hidden from the lists (still counted in reports); null = not archived */
  archivedAt: string | null;
  recurringId?: string | null;
  /** Delivery address when it isn't the billing address (Rule 46) */
  shipTo: string | null;
  branchId?: string | null;
  poNumber: string | null;
  /** Tax payable on reverse charge (printed Yes/No on every tax invoice) */
  reverseCharge: boolean;
  /** E-invoice details from the IRP */
  irn: string | null; ackNo: string | null; ackDate: string | null; einvoiceQr: string | null;
}

export interface InvoiceFull extends InvoiceRow {
  items: InvoiceItemRow[]; payments: PaymentRow[]; displayStatus: string;
  /** Advance receipts: how much was set off against invoices, and where */
  adjusted?: number; adjustments?: { invoiceId: string; number: string; amount: number; paymentId: string }[];
}

let ready = false;
function d() {
  const db = getDb();
  if (!ready) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS Invoice (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        number TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        contactId TEXT, companyId TEXT, leadId TEXT,
        customerName TEXT NOT NULL,
        customerGstin TEXT, customerAddress TEXT, customerPhone TEXT, customerEmail TEXT,
        placeOfSupply TEXT,
        taxMode TEXT NOT NULL DEFAULT 'intra',
        issueDate TEXT NOT NULL,
        dueDate TEXT,
        notes TEXT, terms TEXT,
        seller TEXT NOT NULL DEFAULT '{}',
        subtotal INTEGER NOT NULL DEFAULT 0, discount INTEGER NOT NULL DEFAULT 0, taxable INTEGER NOT NULL DEFAULT 0,
        cgst INTEGER NOT NULL DEFAULT 0, sgst INTEGER NOT NULL DEFAULT 0, igst INTEGER NOT NULL DEFAULT 0,
        roundOff INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, paid INTEGER NOT NULL DEFAULT 0,
        publicToken TEXT NOT NULL,
        convertedToId TEXT, convertedFromId TEXT,
        sentAt TEXT,
        createdBy TEXT,
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
        UNIQUE (type, number)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_invoice_token ON Invoice(publicToken);
      CREATE INDEX IF NOT EXISTS idx_invoice_lead ON Invoice(leadId);
      CREATE INDEX IF NOT EXISTS idx_invoice_contact ON Invoice(contactId);
      CREATE TABLE IF NOT EXISTS InvoiceItem (
        id TEXT PRIMARY KEY,
        invoiceId TEXT NOT NULL REFERENCES Invoice(id) ON DELETE CASCADE,
        position INTEGER NOT NULL DEFAULT 0,
        description TEXT NOT NULL,
        hsn TEXT, qty REAL NOT NULL DEFAULT 1, unit TEXT,
        rate INTEGER NOT NULL DEFAULT 0,
        discountPct REAL NOT NULL DEFAULT 0,
        gstRate REAL NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_invoiceitem_inv ON InvoiceItem(invoiceId);
      CREATE TABLE IF NOT EXISTS InvoicePayment (
        id TEXT PRIMARY KEY,
        invoiceId TEXT NOT NULL REFERENCES Invoice(id) ON DELETE CASCADE,
        amount INTEGER NOT NULL,
        paidOn TEXT NOT NULL,
        method TEXT, reference TEXT, note TEXT,
        createdAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_invoicepay_inv ON InvoicePayment(invoiceId);
      -- What happened to documents, for automations ("quote accepted", "payment received"...)
      CREATE TABLE IF NOT EXISTS InvoiceEvent (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        invoiceId TEXT NOT NULL,
        detail TEXT,
        createdAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_invoiceevent_time ON InvoiceEvent(createdAt);
    `);
    if (!(db.prepare("PRAGMA table_info(Invoice)").all() as { name: string }[]).some((c) => c.name === "archivedAt")) db.exec("ALTER TABLE Invoice ADD COLUMN archivedAt TEXT");
    if (!(db.prepare("PRAGMA table_info(Invoice)").all() as { name: string }[]).some((c) => c.name === "recurringId")) db.exec("ALTER TABLE Invoice ADD COLUMN recurringId TEXT");
    const payCols = (db.prepare("PRAGMA table_info(InvoicePayment)").all() as { name: string }[]).map((c) => c.name);
    if (!payCols.includes("tds")) db.exec("ALTER TABLE InvoicePayment ADD COLUMN tds INTEGER NOT NULL DEFAULT 0");
    if (!payCols.includes("accountId")) db.exec("ALTER TABLE InvoicePayment ADD COLUMN accountId TEXT");
    if (!payCols.includes("receiptId")) db.exec("ALTER TABLE InvoicePayment ADD COLUMN receiptId TEXT");
    db.exec("CREATE INDEX IF NOT EXISTS idx_invoicepay_receipt ON InvoicePayment(receiptId)");
    const invCols = (db.prepare("PRAGMA table_info(Invoice)").all() as { name: string }[]).map((c) => c.name);
    for (const [c, t] of [["shipTo", "TEXT"], ["poNumber", "TEXT"], ["reverseCharge", "INTEGER NOT NULL DEFAULT 0"], ["irn", "TEXT"], ["ackNo", "TEXT"], ["ackDate", "TEXT"], ["einvoiceQr", "TEXT"], ["opening", "INTEGER NOT NULL DEFAULT 0"], ["branchId", "TEXT"]])
      if (!invCols.includes(c)) db.exec(`ALTER TABLE Invoice ADD COLUMN ${c} ${t}`);
    ready = true;
  }
  return db;
}

export type InvoiceEventKind = "sent" | "accepted" | "declined" | "payment" | "paid";

/** Record something that happened to a document so automations can react to it. */
export function emitInvoiceEvent(kind: InvoiceEventKind, invoiceId: string, detail?: string) {
  try {
    d().prepare("INSERT INTO InvoiceEvent (id, kind, invoiceId, detail, createdAt) VALUES (?, ?, ?, ?, ?)")
      .run(createId(), kind, invoiceId, detail ?? null, new Date().toISOString());
  } catch (e) { console.warn("[invoice-event]", e); }
  // Industry packs react too (e.g. a repair moves to Payment received)
  if (kind === "sent") void import("@/lib/inventory-links").then((m) => m.runInventoryLinks()).catch(() => {});
  if (kind === "paid") void import("@/lib/packs/hooks").then((h) => h.invoicePaid(invoiceId)).catch((e) => console.warn("[invoice-event] pack", e));
  if (kind === "sent" || kind === "payment" || kind === "paid") void import("@/lib/packs/hooks").then((h) => h.invoiceChanged(invoiceId)).catch(() => {});
}

// ── Business settings (Settings table, keys inv.*) ───────────────────────────

const SELLER_KEYS = ["name", "address", "gstin", "state", "phone", "email", "pan", "bankName", "accountName", "accountNo", "ifsc", "upi", "registered",
  "signatory", "designation", "bigTurnover", "einvoice"] as const;
export const INVOICE_SETTING_KEYS = [
  ...SELLER_KEYS.map((k) => `inv.${k}`),
  "inv.prefixInvoice", "inv.prefixQuote", "inv.terms", "inv.notes", "inv.dueDays", "inv.quoteDays", "inv.logo", "inv.signature", "inv.numberStyle",
  "inv.waTemplate", "inv.waTemplateQuote", "inv.upiQr", "inv.upiQrLink", "inv.waText", "inv.waTextQuote",
  "inv.advances", "inv.prefixProforma", "inv.prefixReceipt",
];
/** Logo and signature images (data URLs), read when a document is shown, not copied into every document. */
export function getInvoiceAssets(): { logo: string; signature: string; upiQr: string } {
  return { logo: settings.get("inv.logo") ?? "", signature: settings.get("inv.signature") ?? "", upiQr: settings.get("inv.upiQr") ?? "" };
}

export function getSeller(): Seller {
  const g = (k: string) => settings.get(`inv.${k}`) ?? "";
  const gstin = g("gstin").toUpperCase();
  return {
    name: g("name"), address: g("address"), gstin, state: g("state") || stateFromGstin(gstin), phone: g("phone"), email: g("email"), pan: g("pan") || (validGstin(gstin) ? gstin.slice(2, 12) : ""),
    bankName: g("bankName"), accountName: g("accountName"), accountNo: g("accountNo"), ifsc: g("ifsc"), upi: g("upi"),
    registered: g("registered") !== "0",
    signatory: g("signatory"), designation: g("designation"), bigTurnover: g("bigTurnover") === "1", einvoice: g("einvoice") === "1",
    ...(g("upiQrLink") ? { upiQrLink: g("upiQrLink") } : {}),
  };
}

export function getInvoiceDefaults() {
  const g = (k: string, f = "") => settings.get(`inv.${k}`) ?? f;
  return {
    prefixInvoice: g("prefixInvoice", "INV/"), prefixQuote: g("prefixQuote", "QT/"),
    /** Advance payments: proforma invoices and GST receipt vouchers (off until switched on) */
    advances: g("advances") === "1", prefixProforma: g("prefixProforma", "PI/"), prefixReceipt: g("prefixReceipt", "RV/"),
    /** "fy": INV/2026-27/0001, restarting every April. "continuous": INV-000001 running on (Zoho style, easy to carry on after moving over). */
    numberStyle: (g("numberStyle", "fy") === "continuous" ? "continuous" : "fy") as "fy" | "continuous",
    terms: g("terms"), notes: g("notes"),
    dueDays: Math.max(0, Number(g("dueDays", "15")) || 0), quoteDays: Math.max(1, Number(g("quoteDays", "15")) || 15),
    /** WhatsApp template ("name|language") sent when the customer hasn't messaged in 24 hours; "-" = none. Default: the ready-made ones. */
    waTemplate: g("waTemplate") || "invoice_available|en", waTemplateQuote: g("waTemplateQuote") || "quote_available|en",
    /** The WhatsApp message sent with the PDF inside the 24-hour window ("" = the built-in one). {{customer}} {{number}} {{amount}} {{due}} {{link}} {{business}} */
    waText: g("waText"), waTextQuote: g("waTextQuote"),
  };
}

// ── Numbering: PREFIX + financial year + running number, restarting every April ──

/** Which counter a document type uses: per financial year, or one running counter. */
function seqKey(type: DocType, issueDate: string) {
  return getInvoiceDefaults().numberStyle === "continuous" ? `inv.seq.${type}.all` : `inv.seq.${type}.${financialYear(issueDate)}`;
}
function prefixFor(type: DocType, d = getInvoiceDefaults()): string {
  return type === "invoice" ? d.prefixInvoice : type === "quote" ? d.prefixQuote : type === "proforma" ? d.prefixProforma : d.prefixReceipt;
}
export function formatNumber(type: DocType, n: number, issueDate: string): string {
  const d = getInvoiceDefaults();
  const prefix = prefixFor(type, d);
  return d.numberStyle === "continuous" ? `${prefix}${String(n).padStart(6, "0")}` : `${prefix}${financialYear(issueDate)}/${String(n).padStart(4, "0")}`;
}
/**
 * The next number follows the newest document that exists in the series, so numbers of deleted documents
 * (tests, mistakes) are given out again instead of leaving a gap. A "next number" set in settings (carrying on
 * from another app) is kept as a floor.
 */
function highestInSeries(type: DocType, issueDate: string): number {
  const def = getInvoiceDefaults();
  const prefix = prefixFor(type, def).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = def.numberStyle === "continuous" ? new RegExp(`^${prefix}(\\d+)$`) : new RegExp(`^${prefix}${financialYear(issueDate)}/(\\d+)$`);
  let max = 0;
  for (const r of d().prepare("SELECT number FROM Invoice WHERE type = ?").all(type) as { number: string }[]) {
    const m = re.exec(r.number);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}
/** The settings floor for a series. First use on an install that predates it: an empty series keeps its old counter (a number set to carry on). */
function seqFloor(type: DocType, issueDate: string): number {
  const key = seqKey(type, issueDate), fk = key.replace(/^inv\.seq\./, "inv.seqfloor.");
  const saved = settings.get(fk);
  if (saved != null) return Number(saved) || 0;
  const floor = highestInSeries(type, issueDate) === 0 ? Number(settings.get(key) ?? "0") || 0 : 0;
  settings.set(fk, String(floor));
  return floor;
}
const nextInSeries = (type: DocType, issueDate: string) => Math.max(highestInSeries(type, issueDate), seqFloor(type, issueDate)) + 1;

/** The number the next document will get (for settings), and setting it (to carry on from another app). */
export function peekNextNumber(type: DocType): { n: number; number: string } {
  const today = businessToday();
  const n = nextInSeries(type, today);
  return { n, number: formatNumber(type, n, today) };
}
export function setNextNumber(type: DocType, n: number) {
  const today = businessToday();
  seqFloor(type, today); // make sure the floor key exists before overwriting it
  settings.set(seqKey(type, today).replace(/^inv\.seq\./, "inv.seqfloor."), String(Math.max(0, Math.floor(n) - 1)));
}

export function nextNumber(type: DocType, issueDate: string): string {
  const db = d();
  const run = db.transaction(() => {
    for (let n = nextInSeries(type, issueDate); ; n++) {
      const number = formatNumber(type, n, issueDate);
      if (!db.prepare("SELECT 1 FROM Invoice WHERE type = ? AND number = ?").get(type, number)) return number;
    }
  });
  return run();
}

// ── Reading ──────────────────────────────────────────────────────────────────

type RawRow = Omit<InvoiceRow, "seller" | "reverseCharge"> & { seller: string; reverseCharge: number };
const parseRow = (r: RawRow): InvoiceRow => {
  let seller = {} as Seller;
  try { seller = JSON.parse(r.seller); } catch { /* keep empty */ }
  return { ...r, seller, reverseCharge: !!r.reverseCharge };
};

const today = () => businessToday();

export function displayStatus(r: Pick<InvoiceRow, "type" | "status" | "dueDate" | "total" | "paid"> & { adjusted?: number }): string {
  // An advance receipt: received, then adjusted against the tax invoice
  if (r.type === "receipt" && r.status === "paid") return (r.adjusted ?? 0) >= r.total ? "adjusted" : "received";
  if (r.type === "invoice" && (r.status === "sent" || r.status === "partial") && r.dueDate && r.dueDate < today() && r.paid < r.total) return "overdue";
  if (isEstimate(r.type) && r.status === "sent" && r.dueDate && r.dueDate < today()) return "expired";
  return r.status;
}

function full(row: InvoiceRow): InvoiceFull {
  const db = d();
  // A draft isn't issued yet, so it shows the business / branch details as they are now (fixing them fixes the draft)
  if (row.status === "draft") row = { ...row, seller: { ...sellerFor(row.branchId ?? defaultBranchId()), ...pickTax(row.seller) } };
  const items = db.prepare("SELECT * FROM InvoiceItem WHERE invoiceId = ? ORDER BY position").all(row.id) as InvoiceItemRow[];
  const payments = db.prepare("SELECT * FROM InvoicePayment WHERE invoiceId = ? ORDER BY paidOn, createdAt").all(row.id) as PaymentRow[];
  if (row.type === "receipt") {
    const adjustments = db.prepare("SELECT p.invoiceId, i.number, p.amount, p.id AS paymentId FROM InvoicePayment p JOIN Invoice i ON i.id = p.invoiceId WHERE p.receiptId = ? ORDER BY p.paidOn, p.createdAt").all(row.id) as NonNullable<InvoiceFull["adjustments"]>;
    const adjusted = adjustments.reduce((s, a) => s + a.amount, 0);
    return { ...row, items, payments, adjusted, adjustments, displayStatus: displayStatus({ ...row, adjusted }) };
  }
  return { ...row, items, payments, displayStatus: displayStatus(row) };
}

/** Tax settings stay as the draft was worked out with (they decide its totals) */
const pickTax = (s: Seller) => ({ registered: !!s.registered, state: s.state ?? "", gstin: s.gstin ?? "", pan: s.pan ?? "", bigTurnover: s.bigTurnover, einvoice: s.einvoice });

export function getInvoice(id: string): InvoiceFull | null {
  const r = d().prepare("SELECT * FROM Invoice WHERE id = ?").get(id) as RawRow | undefined;
  return r ? full(parseRow(r)) : null;
}

export function getByToken(token: string): InvoiceFull | null {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const r = d().prepare("SELECT * FROM Invoice WHERE publicToken = ?").get(token) as RawRow | undefined;
  return r ? full(parseRow(r)) : null;
}

export type InvoiceListItem = InvoiceRow & { displayStatus: string; adjusted?: number };

/** `archived`: "include" (default, for reports and totals), "exclude" (the lists) or "only" (the Archived filter). */
export function listInvoices(f: { type?: DocType; status?: string; q?: string; contactId?: string; leadId?: string; limit?: number; archived?: "include" | "exclude" | "only" } = {}): InvoiceListItem[] {
  const where: string[] = [], args: unknown[] = [];
  if (f.archived === "exclude") where.push("archivedAt IS NULL");
  if (f.archived === "only") where.push("archivedAt IS NOT NULL");
  if (f.type) { where.push("type = ?"); args.push(f.type); }
  if (f.contactId) { where.push("contactId = ?"); args.push(f.contactId); }
  if (f.leadId) { where.push("leadId = ?"); args.push(f.leadId); }
  if (f.q) { where.push("(customerName LIKE ? OR number LIKE ?)"); args.push(`%${f.q}%`, `%${f.q}%`); }
  // Advance receipts: how much of each was already adjusted against invoices
  const adj = f.type === "receipt" || !f.type ? ", (SELECT COALESCE(SUM(p.amount),0) FROM InvoicePayment p WHERE p.receiptId = Invoice.id) AS adjusted" : "";
  const rows = d().prepare(`SELECT *${adj} FROM Invoice ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY issueDate DESC, createdAt DESC LIMIT ?`)
    .all(...args, Math.min(Math.max(f.limit ?? 300, 1), 1000)) as (RawRow & { adjusted?: number })[];
  const out = rows.map((r) => {
    const { adjusted, ...rest } = r;
    const p = parseRow(rest), a = r.type === "receipt" ? { adjusted: adjusted ?? 0 } : {};
    return { ...p, ...a, displayStatus: displayStatus({ ...p, ...a }) };
  });
  // "unpaid" = everything still owed (sent, part paid or overdue)
  if (f.status === "unpaid") return out.filter((r) => ["sent", "partial", "overdue"].includes(r.displayStatus));
  return f.status ? out.filter((r) => r.displayStatus === f.status) : out;
}

/** Sums for the list header: what is owed, what is overdue, what was billed. */
export function summary() {
  const rows = listInvoices({ type: "invoice", limit: 1000 });
  let outstanding = 0, overdue = 0, billed = 0, collected = 0;
  for (const r of rows) {
    if (r.status === "cancelled" || r.status === "draft") continue;
    billed += r.total; collected += r.paid;
    const due = r.total - r.paid;
    outstanding += due;
    if (r.displayStatus === "overdue") overdue += due;
  }
  return { outstanding, overdue, billed, collected };
}

// ── Writing ──────────────────────────────────────────────────────────────────

export interface InvoiceInput {
  type: DocType;
  contactId?: string | null; companyId?: string | null; leadId?: string | null;
  customerName: string; customerGstin?: string | null; customerAddress?: string | null; customerPhone?: string | null; customerEmail?: string | null;
  placeOfSupply?: string | null;
  issueDate: string; dueDate?: string | null;
  notes?: string | null; terms?: string | null;
  items: ItemInput[];
  shipTo?: string | null; poNumber?: string | null; reverseCharge?: boolean;
  irn?: string | null; ackNo?: string | null; ackDate?: string | null; einvoiceQr?: string | null;
  /** A number of their own; undefined = the next number in the series. */
  number?: string;
  /** The branch issuing it: its details print on the invoice */
  branchId?: string | null;
}

const clean = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

function totalsFor(input: InvoiceInput, seller: Seller) {
  const mode = taxMode(seller.state, input.placeOfSupply ?? "", seller.registered);
  return { mode, t: calcDoc(input.items, mode) };
}

function writeItems(invoiceId: string, items: ItemInput[]) {
  const db = d();
  db.prepare("DELETE FROM InvoiceItem WHERE invoiceId = ?").run(invoiceId);
  const ins = db.prepare("INSERT INTO InvoiceItem (id, invoiceId, position, description, hsn, qty, unit, rate, discountPct, gstRate) VALUES (?,?,?,?,?,?,?,?,?,?)");
  items.forEach((it, i) => ins.run(createId(), invoiceId, i, String(it.description).trim().slice(0, 500), clean(it.hsn, 20), it.qty, clean(it.unit, 20), Math.round(it.rate), it.discountPct ?? 0, it.gstRate));
}

/**
 * `number` keeps a number from other software (moving books over); `opening` marks an unpaid invoice
 * carried over from before the books start, which the books post against opening balances, not sales.
 */
export function createInvoice(input: InvoiceInput, userId: string | null, extra: { convertedFromId?: string; status?: InvoiceStatus; number?: string; opening?: boolean } = {}): InvoiceFull {
  const db = d();
  // No branch picked (the lead has none): the main branch, so its details print
  if (!input.branchId) { const def = defaultBranchId(); if (def) input = { ...input, branchId: def }; }
  const seller = sellerFor(input.branchId);
  if (!input.terms && input.branchId) input = { ...input, terms: getBranch(input.branchId)?.details.terms || input.terms };
  const { mode, t } = totalsFor(input, seller);
  const id = createId(), now = new Date().toISOString();
  db.transaction(() => {
    const number = extra.number ?? input.number ?? nextNumber(input.type, input.issueDate);
    db.prepare(`INSERT INTO Invoice (id, type, number, status, contactId, companyId, leadId, customerName, customerGstin, customerAddress, customerPhone, customerEmail,
        placeOfSupply, taxMode, issueDate, dueDate, notes, terms, seller, subtotal, discount, taxable, cgst, sgst, igst, roundOff, total, paid,
        publicToken, convertedFromId, createdBy, createdAt, updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?)`).run(
      id, input.type, number, extra.status ?? "draft", input.contactId ?? null, input.companyId ?? null, input.leadId ?? null,
      input.customerName.trim().slice(0, 200), clean(input.customerGstin, 20)?.toUpperCase() ?? null, clean(input.customerAddress, 500),
      clean(input.customerPhone, 40), clean(input.customerEmail, 200), clean(input.placeOfSupply, 2), mode, input.issueDate, clean(input.dueDate, 10),
      clean(input.notes, 2000), clean(input.terms, 2000), JSON.stringify(seller),
      t.subtotal, t.discount, t.taxable, t.cgst, t.sgst, t.igst, t.roundOff, t.total,
      crypto.randomBytes(18).toString("base64url"), extra.convertedFromId ?? null, userId, now, now);
    writeItems(id, input.items);
    writeExtras(id, input);
    if (extra.opening) db.prepare("UPDATE Invoice SET opening = 1 WHERE id = ?").run(id);
  })();
  return getInvoice(id)!;
}

/** Ship-to, PO number, reverse charge and e-invoice details. Undefined fields are left as they are. */
function writeExtras(id: string, input: Pick<InvoiceInput, "shipTo" | "poNumber" | "reverseCharge" | "irn" | "ackNo" | "ackDate" | "einvoiceQr" | "branchId">) {
  const sets: string[] = [], vals: unknown[] = [];
  const put = (col: string, v: unknown) => { sets.push(`${col} = ?`); vals.push(v); };
  if (input.shipTo !== undefined) put("shipTo", clean(input.shipTo, 500));
  if (input.poNumber !== undefined) put("poNumber", clean(input.poNumber, 60));
  if (input.reverseCharge !== undefined) put("reverseCharge", input.reverseCharge ? 1 : 0);
  if (input.irn !== undefined) put("irn", clean(input.irn, 64));
  if (input.ackNo !== undefined) put("ackNo", clean(input.ackNo, 30));
  if (input.ackDate !== undefined) put("ackDate", clean(input.ackDate, 30));
  if (input.einvoiceQr !== undefined) put("einvoiceQr", clean(input.einvoiceQr, 4000));
  if (input.branchId !== undefined) put("branchId", input.branchId && getBranch(input.branchId) ? input.branchId : null);
  if (sets.length) d().prepare(`UPDATE Invoice SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
}

/** Edit a document. Drafts can change everything; once sent only notes, terms and due date can change. */
export function updateInvoice(id: string, input: InvoiceInput): InvoiceFull | null {
  const db = d();
  const cur = getInvoice(id);
  if (!cur) return null;
  const now = new Date().toISOString();
  if (cur.status !== "draft") {
    const keep = <T,>(v: T | undefined, old: T | null) => (v === undefined ? old : v);
    db.prepare("UPDATE Invoice SET notes = ?, terms = ?, dueDate = ?, updatedAt = ? WHERE id = ?").run(
      clean(keep(input.notes, cur.notes), 2000), clean(keep(input.terms, cur.terms), 2000), clean(keep(input.dueDate, cur.dueDate), 10), now, id);
    // E-invoice details are often added once the IRP has answered, so they stay editable
    writeExtras(id, { irn: input.irn, ackNo: input.ackNo, ackDate: input.ackDate, einvoiceQr: input.einvoiceQr });
    return getInvoice(id);
  }
  const seller = sellerFor(input.branchId);
  const { mode, t } = totalsFor(input, seller);
  db.transaction(() => {
    db.prepare(`UPDATE Invoice SET contactId=?, companyId=?, leadId=?, customerName=?, customerGstin=?, customerAddress=?, customerPhone=?, customerEmail=?,
        placeOfSupply=?, taxMode=?, issueDate=?, dueDate=?, notes=?, terms=?, seller=?, subtotal=?, discount=?, taxable=?, cgst=?, sgst=?, igst=?, roundOff=?, total=?, updatedAt=? WHERE id=?`).run(
      input.contactId ?? null, input.companyId ?? null, input.leadId ?? null, input.customerName.trim().slice(0, 200),
      clean(input.customerGstin, 20)?.toUpperCase() ?? null, clean(input.customerAddress, 500), clean(input.customerPhone, 40), clean(input.customerEmail, 200),
      clean(input.placeOfSupply, 2), mode, input.issueDate, clean(input.dueDate, 10), clean(input.notes, 2000), clean(input.terms, 2000), JSON.stringify(seller),
      t.subtotal, t.discount, t.taxable, t.cgst, t.sgst, t.igst, t.roundOff, t.total, now, id);
    if (input.number && input.number !== cur.number) db.prepare("UPDATE Invoice SET number = ? WHERE id = ?").run(input.number, id);
    writeItems(id, input.items);
    writeExtras(id, input);
  })();
  return getInvoice(id);
}

/** Another invoice (or quote) already has this number. */
export function numberTaken(type: DocType, number: string, exceptId?: string): boolean {
  return !!d().prepare("SELECT 1 FROM Invoice WHERE type = ? AND number = ? AND id != ?").get(type, number, exceptId ?? "");
}

export function setStatus(id: string, status: InvoiceStatus): InvoiceFull | null {
  const cur = getInvoice(id);
  if (!cur) return null;
  const now = new Date().toISOString();
  d().prepare("UPDATE Invoice SET status = ?, sentAt = CASE WHEN ? = 'sent' AND sentAt IS NULL THEN ? ELSE sentAt END, updatedAt = ? WHERE id = ?").run(status, status, now, now, id);
  if (status !== cur.status) {
    // A tax invoice made from a proforma: issuing it sets off the advances received against that proforma
    if (status === "sent" && cur.type === "invoice" && cur.status === "draft") applyProformaAdvances(id);
    if (status === "sent" && !cur.sentAt) emitInvoiceEvent("sent", id);
    if (status === "accepted") emitInvoiceEvent("accepted", id);
    if (status === "rejected") emitInvoiceEvent("declined", id);
  }
  return getInvoice(id);
}

export function removeInvoice(id: string) { d().prepare("DELETE FROM Invoice WHERE id = ?").run(id); }

export function setArchived(id: string, on: boolean) {
  d().prepare("UPDATE Invoice SET archivedAt = ?, updatedAt = ? WHERE id = ?").run(on ? new Date().toISOString() : null, new Date().toISOString(), id);
}

/**
 * Archive hides a finished document from the lists. Invoices still owed (sent, part paid, overdue)
 * can't be archived: they'd vanish while money is due. Record the payment or cancel first.
 */
export function archiveBlock(inv: Pick<InvoiceFull, "type" | "displayStatus">): string | null {
  if (inv.type === "invoice" && ["sent", "partial", "overdue"].includes(inv.displayStatus)) return "Money is still owed on this invoice. Record the payment or cancel it first.";
  if (inv.type === "receipt" && inv.displayStatus === "received") return "This advance isn't adjusted against an invoice yet. Adjust it or cancel the receipt first.";
  return null;
}

/**
 * Delete removes a document for good. Drafts: anyone who can edit them. Quotes and cancelled invoices
 * without payments: admins only. Issued invoices must be cancelled first, so the GST record stays complete.
 */
export function deleteBlock(inv: Pick<InvoiceFull, "type" | "status" | "payments"> & { adjustments?: InvoiceFull["adjustments"] }, isAdmin: boolean): string | null {
  if (inv.adjustments?.length) return "This advance is adjusted against an invoice. Remove it from the invoice's payments first.";
  if (inv.status === "draft") return null;
  if (!isAdmin) return "Only an admin can delete a document that was already issued.";
  if (inv.payments.length) return "This invoice has payments recorded. Remove them first.";
  if (inv.type === "invoice" && inv.status !== "cancelled") return "Issued invoices can't be deleted. Cancel it first (it stays on record), then delete if you really need to.";
  if (inv.type === "receipt" && inv.status !== "cancelled") return "Issued receipts can't be deleted. Cancel it first (it stays on record), then delete if you really need to.";
  return null;
}

function refreshPaid(id: string) {
  const db = d();
  const inv = getInvoice(id);
  if (!inv) return;
  const paid = (db.prepare("SELECT COALESCE(SUM(amount + tds),0) s FROM InvoicePayment WHERE invoiceId = ?").get(id) as { s: number }).s;
  let status: InvoiceStatus = inv.status;
  if (inv.status !== "cancelled" && inv.status !== "draft") status = paid >= inv.total && inv.total > 0 ? "paid" : paid > 0 ? "partial" : "sent";
  db.prepare("UPDATE Invoice SET paid = ?, status = ?, updatedAt = ? WHERE id = ?").run(paid, status, new Date().toISOString(), id);
  if (status === "paid" && inv.status !== "paid") emitInvoiceEvent("paid", id);
}

export function addPayment(id: string, p: { amount: number; paidOn: string; method?: string | null; reference?: string | null; note?: string | null; tds?: number; accountId?: string | null; receiptId?: string | null }): InvoiceFull | null {
  const inv = getInvoice(id);
  if (!inv || (inv.type !== "invoice" && inv.type !== "receipt")) return null;
  d().prepare("INSERT INTO InvoicePayment (id, invoiceId, amount, paidOn, method, reference, note, tds, accountId, receiptId, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(createId(), id, Math.round(p.amount), p.paidOn, clean(p.method, 40), clean(p.reference, 100), clean(p.note, 300), Math.max(0, Math.round(p.tds ?? 0)), p.accountId ?? null, p.receiptId ?? null, new Date().toISOString());
  // Recording a payment on a draft sends it out as issued (the route checks it can be issued first)
  if (inv.status === "draft") setStatus(id, "sent");
  emitInvoiceEvent("payment", id, String(Math.round(p.amount)));
  refreshPaid(id);
  return getInvoice(id);
}

export function removePayment(invoiceId: string, paymentId: string): InvoiceFull | null {
  d().prepare("DELETE FROM InvoicePayment WHERE id = ? AND invoiceId = ?").run(paymentId, invoiceId);
  refreshPaid(invoiceId);
  return getInvoice(invoiceId);
}

// ── Advances (receipt vouchers) ───────────────────────────────────────────────

type Party = Pick<InvoiceRow, "companyId" | "contactId" | "customerName" | "customerGstin">;
/** Same customer: the same saved contact / business, or the same name (and no different GSTIN) */
const sameCustomer = (a: Party, b: Party) =>
  (!!a.companyId && a.companyId === b.companyId) || (!!a.contactId && a.contactId === b.contactId)
  || (a.customerName.trim().toLowerCase() === b.customerName.trim().toLowerCase() && (!a.customerGstin || !b.customerGstin || a.customerGstin === b.customerGstin));

/** Advance receipts of this invoice's customer with money not yet adjusted, oldest first. */
export function openAdvances(invoiceId: string): { id: string; number: string; issueDate: string; total: number; left: number; proformaId: string | null }[] {
  const inv = getInvoice(invoiceId);
  if (!inv || inv.type !== "invoice") return [];
  return listInvoices({ type: "receipt", limit: 1000 })
    .filter((r) => r.status === "paid" && sameCustomer(r, inv) && r.total - (r.adjusted ?? 0) > 0)
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.createdAt.localeCompare(b.createdAt))
    .map((r) => ({ id: r.id, number: r.number, issueDate: r.issueDate, total: r.total, left: r.total - (r.adjusted ?? 0), proformaId: r.convertedFromId }));
}

/**
 * Set off an advance receipt against a tax invoice (shows on the invoice as a payment; no new money).
 * `amount` defaults to as much as both allow. Returns an error message, or null when done.
 */
export function applyAdvance(invoiceId: string, receiptId: string, amount?: number): string | null {
  const inv = getInvoice(invoiceId), rv = getInvoice(receiptId);
  if (!inv || inv.type !== "invoice") return "Pick an invoice";
  if (!rv || rv.type !== "receipt" || rv.status !== "paid") return "Pick an advance receipt that was received";
  if (inv.status === "draft" || inv.status === "cancelled") return "Issue the invoice first";
  if (!sameCustomer(rv, inv)) return "That advance is from another customer";
  const left = rv.total - (rv.adjusted ?? 0), due = inv.total - inv.paid;
  const amt = Math.min(left, due, amount && amount > 0 ? Math.round(amount) : Infinity);
  if (amt <= 0) return left <= 0 ? "That advance is already fully adjusted" : "Nothing is left to pay on this invoice";
  addPayment(invoiceId, { amount: amt, paidOn: inv.issueDate > rv.issueDate ? inv.issueDate : rv.issueDate, method: "Advance", reference: rv.number, note: "Advance adjusted", receiptId: rv.id });
  d().prepare("UPDATE Invoice SET updatedAt = ? WHERE id = ?").run(new Date().toISOString(), rv.id);
  return null;
}

/** When an invoice made from a proforma (or quote) is issued, the advances received against it are set off. */
function applyProformaAdvances(invoiceId: string) {
  const inv = getInvoice(invoiceId);
  if (!inv?.convertedFromId) return;
  const from = getInvoice(inv.convertedFromId);
  if (!from || !isEstimate(from.type)) return;
  for (const a of openAdvances(invoiceId).filter((a) => a.proformaId === from.id)) applyAdvance(invoiceId, a.id);
}

/** Turn a quote or proforma into a draft invoice (keeps customer, items, notes). It is marked accepted. */
export function convertQuote(id: string, userId: string | null): InvoiceFull | null {
  const q = getInvoice(id);
  if (!q || !isEstimate(q.type)) return null;
  if (q.convertedToId) return getInvoice(q.convertedToId);
  const defaults = getInvoiceDefaults();
  const issue = today();
  const due = addDays(issue, defaults.dueDays);
  const inv = createInvoice({
    type: "invoice", contactId: q.contactId, companyId: q.companyId, leadId: q.leadId,
    customerName: q.customerName, customerGstin: q.customerGstin, customerAddress: q.customerAddress, customerPhone: q.customerPhone, customerEmail: q.customerEmail,
    placeOfSupply: q.placeOfSupply, issueDate: issue, dueDate: due, notes: q.notes, terms: defaults.terms || q.terms,
    items: q.items.map((i) => ({ description: i.description, hsn: i.hsn, qty: i.qty, unit: i.unit, rate: i.rate, discountPct: i.discountPct, gstRate: i.gstRate })),
  }, userId, { convertedFromId: q.id });
  d().prepare("UPDATE Invoice SET convertedToId = ?, status = 'accepted', updatedAt = ? WHERE id = ?").run(inv.id, new Date().toISOString(), q.id);
  if (q.status !== "accepted") emitInvoiceEvent("accepted", q.id);
  return inv;
}

/** The customer accepts or declines a quote from the public page. */
export function respondToQuote(token: string, accept: boolean): { invoice: InvoiceFull; changed: boolean } | null {
  return d().transaction(() => {
    const quote = getByToken(token);
    if (!quote || quote.type !== "quote" || quote.status === "draft") return null;
    if (quote.convertedToId || quote.displayStatus !== "sent" || quote.archivedAt) return { invoice: quote, changed: false };
    const invoice = setStatus(quote.id, accept ? "accepted" : "rejected");
    return invoice ? { invoice, changed: true } : null;
  }).immediate();
}

// ── Dashboard ────────────────────────────────────────────────────────────────

/** Everything the Invoice dashboard shows, in one pass. Money in paise. */
export function dashboard(canSee: (r: InvoiceListItem) => boolean = () => true) {
  const invoices = listInvoices({ type: "invoice", limit: 1000 }).filter(canSee);
  const quotes = listInvoices({ type: "quote", limit: 1000 }).filter(canSee);
  const month = new Date().toISOString().slice(0, 7);
  let outstanding = 0, overdue = 0, overdueCount = 0, billedMonth = 0, taxMonth = 0, drafts = 0;
  const aging = { current: 0, d1_30: 0, d31_60: 0, d60: 0 };
  const today = Date.now();
  for (const r of invoices) {
    if (r.status === "draft") { if (!r.archivedAt) drafts++; continue; }
    if (r.status === "cancelled") continue;
    const due = r.total - r.paid;
    if (r.issueDate.startsWith(month)) { billedMonth += r.total; taxMonth += r.cgst + r.sgst + r.igst; }
    if (due <= 0) continue;
    outstanding += due;
    if (r.displayStatus === "overdue") { overdue += due; overdueCount++; }
    const late = r.dueDate ? Math.floor((today - Date.parse(r.dueDate)) / 864e5) : 0;
    if (late <= 0) aging.current += due; else if (late <= 30) aging.d1_30 += due; else if (late <= 60) aging.d31_60 += due; else aging.d60 += due;
  }
  // Money that came in this month (advances adjusted against invoices came in earlier, as the advance)
  const pay = d().prepare("SELECT COALESCE(SUM(amount),0) AS s FROM InvoicePayment WHERE paidOn LIKE ? AND receiptId IS NULL").get(`${month}%`) as { s: number };
  const quotesOpen = quotes.filter((q) => q.status === "sent" && q.displayStatus === "sent");
  const quotesAccepted = quotes.filter((q) => q.status === "accepted").length;
  return {
    outstanding, overdue, overdueCount, billedMonth, taxMonth, collectedMonth: pay.s, drafts, aging,
    quotesOpen: quotesOpen.length, quotesOpenValue: quotesOpen.reduce((s, q) => s + q.total, 0), quotesAccepted,
    needsAttention: invoices.filter((r) => r.displayStatus === "overdue").sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "")).slice(0, 5),
    recent: [...invoices, ...quotes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6),
  };
}

/** Why this invoice can't be issued yet (GST rules), or null. Uses current settings for turnover and e-invoicing. */
export function issueBlock(inv: InvoiceFull): string | null {
  if (inv.type !== "invoice") return null;
  const cur = getSeller();
  const { errors } = checkInvoice({ ...inv, type: "invoice" }, { ...inv.seller, bigTurnover: cur.bigTurnover, einvoice: cur.einvoice });
  return errors.length ? errors.join(" ") : null;
}
