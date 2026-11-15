/**
 * GST reports from issued invoices: a sales register and a GSTR-1 style summary (B2B, B2C large,
 * B2C small, nil-rated, HSN, documents issued). A working summary for the business and its CA,
 * not a filing: the CA checks it and files on the GST portal.
 *
 * Money is paise. Drafts are ignored; cancelled invoices are listed in the register and the
 * documents count, but not in any totals.
 */
import { calcLine } from "@/lib/gst";
import { getInvoice, listInvoices, type InvoiceFull } from "@/lib/invoice-db";

/** B2C invoices to another state above this value (incl. tax) go in B2C Large. ₹1,00,000 for invoices from 1 Aug 2024. */
export const B2CL_LIMIT = 1_00_000_00;

type Tax = { taxable: number; igst: number; cgst: number; sgst: number };
const zero = (): Tax => ({ taxable: 0, igst: 0, cgst: 0, sgst: 0 });
const add = (a: Tax, b: Tax) => { a.taxable += b.taxable; a.igst += b.igst; a.cgst += b.cgst; a.sgst += b.sgst; };

export interface RegisterRow extends Tax {
  id: string; number: string; date: string; customer: string; gstin: string | null; pos: string; status: string; total: number; paid: number; kind: "B2B" | "B2CL" | "B2CS" | "—";
}
export interface RateRow extends Tax { rate: number }
export interface B2BRow extends Tax { number: string; date: string; customer: string; gstin: string; pos: string; total: number; rates: RateRow[] }
export interface B2CLRow extends Tax { number: string; date: string; customer: string; pos: string; total: number; rates: RateRow[] }
export interface B2CSRow extends Tax { pos: string; rate: number; supply: "Intra-state" | "Inter-state" }
export interface HsnRow extends Tax { hsn: string; rate: number; kind: "B2B" | "B2C"; qty: number; unit: string; total: number }

export interface GstReport {
  from: string; to: string; registered: boolean; sellerState: string;
  totals: Tax & { count: number; total: number; cancelled: number };
  register: RegisterRow[]; b2b: B2BRow[]; b2cl: B2CLRow[]; b2cs: B2CSRow[]; nil: { taxable: number; count: number }; hsn: HsnRow[];
  docs: { from: string; to: string; issued: number; cancelled: number } | null;
}

/** Per-rate taxable and tax for one invoice, from its stored lines. Zero-rated lines are returned separately. */
function splitByRate(inv: InvoiceFull): { rates: RateRow[]; nil: number } {
  const m = new Map<number, RateRow>();
  let nil = 0;
  for (const it of inv.items) {
    const l = calcLine({ description: it.description, hsn: it.hsn, qty: it.qty, unit: it.unit, rate: it.rate, discountPct: it.discountPct, gstRate: it.gstRate }, inv.taxMode);
    const rate = inv.taxMode === "none" ? 0 : it.gstRate;
    if (rate === 0) { nil += l.taxable; continue; }
    const r = m.get(rate) ?? { rate, ...zero() };
    add(r, l);
    m.set(rate, r);
  }
  return { rates: [...m.values()].sort((a, b) => a.rate - b.rate), nil };
}

export function gstReport(from: string, to: string): GstReport {
  const all = listInvoices({ type: "invoice", limit: 1000 })
    .filter((r) => r.status !== "draft" && !(r as { opening?: number }).opening && r.issueDate >= from && r.issueDate <= to) // balances carried over from old books aren't new supplies
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number));
  const full = all.map((r) => getInvoice(r.id)!).filter(Boolean);
  const sellerState = full.find((i) => i.seller.state)?.seller.state ?? "";
  const registered = full.length === 0 || full.some((i) => i.taxMode !== "none");

  const totals = { ...zero(), count: 0, total: 0, cancelled: 0 };
  const register: RegisterRow[] = [], b2b: B2BRow[] = [], b2cl: B2CLRow[] = [];
  const b2cs = new Map<string, B2CSRow>(), hsn = new Map<string, HsnRow>();
  const nil = { taxable: 0, count: 0 };

  for (const inv of full) {
    const pos = inv.placeOfSupply || inv.seller.state || "";
    const cancelled = inv.status === "cancelled";
    const kind: RegisterRow["kind"] = cancelled ? "—" : inv.customerGstin ? "B2B" : inv.taxMode === "inter" && inv.total > B2CL_LIMIT ? "B2CL" : "B2CS";
    register.push({ id: inv.id, number: inv.number, date: inv.issueDate, customer: inv.customerName, gstin: inv.customerGstin, pos, status: inv.displayStatus,
      taxable: inv.taxable, igst: inv.igst, cgst: inv.cgst, sgst: inv.sgst, total: inv.total, paid: inv.paid, kind });
    if (cancelled) { totals.cancelled++; continue; }
    totals.count++; totals.total += inv.total; add(totals, inv);

    const { rates, nil: nilValue } = splitByRate(inv);
    if (nilValue) { nil.taxable += nilValue; nil.count++; }
    const sum = rates.reduce((s, r) => { add(s, r); return s; }, zero());
    if (kind === "B2B") b2b.push({ number: inv.number, date: inv.issueDate, customer: inv.customerName, gstin: inv.customerGstin!, pos, total: inv.total, rates, ...sum });
    else if (kind === "B2CL") b2cl.push({ number: inv.number, date: inv.issueDate, customer: inv.customerName, pos, total: inv.total, rates, ...sum });
    else for (const r of rates) {
      const key = `${pos}|${r.rate}`;
      const row = b2cs.get(key) ?? { pos, rate: r.rate, supply: inv.taxMode === "inter" ? "Inter-state" : "Intra-state", ...zero() };
      add(row, r);
      b2cs.set(key, row);
    }

    // HSN summary, split B2B / B2C as the return asks
    for (const it of inv.items) {
      const l = calcLine({ description: it.description, hsn: it.hsn, qty: it.qty, unit: it.unit, rate: it.rate, discountPct: it.discountPct, gstRate: it.gstRate }, inv.taxMode);
      const rate = inv.taxMode === "none" ? 0 : it.gstRate;
      const k: HsnRow["kind"] = inv.customerGstin ? "B2B" : "B2C";
      const code = (it.hsn ?? "").trim() || "(no HSN)";
      const key = `${k}|${code}|${rate}`;
      const row = hsn.get(key) ?? { hsn: code, rate, kind: k, qty: 0, unit: it.unit ?? "", total: 0, ...zero() };
      add(row, l); row.qty += it.qty; row.total += l.total;
      hsn.set(key, row);
    }
  }

  const issued = register.map((r) => r.number);
  return {
    from, to, registered, sellerState, totals, register, b2b, b2cl,
    b2cs: [...b2cs.values()].sort((a, b) => a.pos.localeCompare(b.pos) || a.rate - b.rate),
    nil,
    hsn: [...hsn.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.hsn.localeCompare(b.hsn) || a.rate - b.rate),
    docs: issued.length ? { from: issued[0], to: issued[issued.length - 1], issued: issued.length, cancelled: totals.cancelled } : null,
  };
}

// ── CSV export ───────────────────────────────────────────────────────────────

const rs = (p: number) => (p / 100).toFixed(2);
const cell = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (head: string[], rows: unknown[][]) => [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export const REPORT_SECTIONS = ["register", "b2b", "b2cl", "b2cs", "hsn", "docs"] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

/** One section as CSV (opens in Excel). `stateName` turns a state code into its name. */
export function reportCsv(r: GstReport, section: ReportSection, stateName: (c: string) => string): string {
  const pos = (c: string) => (c ? `${c}-${stateName(c)}` : "");
  switch (section) {
    case "register":
      return csv(["Invoice no", "Date", "Customer", "Customer GSTIN", "Place of supply", "Type", "Status", "Taxable value", "IGST", "CGST", "SGST", "Invoice total", "Paid", "Balance"],
        r.register.map((x) => [x.number, x.date, x.customer, x.gstin ?? "", pos(x.pos), x.kind, x.status, rs(x.taxable), rs(x.igst), rs(x.cgst), rs(x.sgst), rs(x.total), rs(x.paid), rs(x.status === "cancelled" ? 0 : x.total - x.paid)]));
    case "b2b":
      return csv(["Customer GSTIN", "Customer", "Invoice no", "Invoice date", "Invoice value", "Place of supply", "Reverse charge", "Rate %", "Taxable value", "IGST", "CGST", "SGST"],
        r.b2b.flatMap((x) => x.rates.map((t) => [x.gstin, x.customer, x.number, x.date, rs(x.total), pos(x.pos), "N", t.rate, rs(t.taxable), rs(t.igst), rs(t.cgst), rs(t.sgst)])));
    case "b2cl":
      return csv(["Invoice no", "Invoice date", "Invoice value", "Place of supply", "Rate %", "Taxable value", "IGST"],
        r.b2cl.flatMap((x) => x.rates.map((t) => [x.number, x.date, rs(x.total), pos(x.pos), t.rate, rs(t.taxable), rs(t.igst)])));
    case "b2cs":
      return csv(["Type", "Place of supply", "Supply", "Rate %", "Taxable value", "IGST", "CGST", "SGST"],
        r.b2cs.map((x) => ["OE", pos(x.pos), x.supply, x.rate, rs(x.taxable), rs(x.igst), rs(x.cgst), rs(x.sgst)]));
    case "hsn":
      return csv(["B2B / B2C", "HSN/SAC", "Rate %", "UQC", "Total quantity", "Total value", "Taxable value", "IGST", "CGST", "SGST"],
        r.hsn.map((x) => [x.kind, x.hsn, x.rate, x.unit, x.qty, rs(x.total), rs(x.taxable), rs(x.igst), rs(x.cgst), rs(x.sgst)]));
    case "docs":
      return csv(["Nature of document", "From", "To", "Total issued", "Cancelled", "Net issued"],
        r.docs ? [["Invoices for outward supply", r.docs.from, r.docs.to, r.docs.issued, r.docs.cancelled, r.docs.issued - r.docs.cancelled]] : []);
  }
}
