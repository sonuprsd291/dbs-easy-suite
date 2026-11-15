/**
 * DBS Easy Invoice: pure GST maths (no database, no I/O).
 * All money is whole paise (integers) so totals never drift.
 */

export const GST_STATES: { code: string; name: string }[] = [
  { code: "01", name: "Jammu & Kashmir" }, { code: "02", name: "Himachal Pradesh" }, { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" }, { code: "05", name: "Uttarakhand" }, { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" }, { code: "08", name: "Rajasthan" }, { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" }, { code: "11", name: "Sikkim" }, { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" }, { code: "14", name: "Manipur" }, { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" }, { code: "17", name: "Meghalaya" }, { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" }, { code: "20", name: "Jharkhand" }, { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" }, { code: "23", name: "Madhya Pradesh" }, { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra & Nagar Haveli and Daman & Diu" }, { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" }, { code: "30", name: "Goa" }, { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" }, { code: "33", name: "Tamil Nadu" }, { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman & Nicobar Islands" }, { code: "36", name: "Telangana" }, { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" }, { code: "97", name: "Other Territory" },
];

export const stateName = (code: string | null | undefined) => GST_STATES.find((s) => s.code === code)?.name ?? "";

/** GST slabs offered in the item dropdown. */
/** GST rates in force since 22 Sep 2025 (GST 2.0): nil, 0.25% (rough diamonds), 3% (gold, silver), 5%, 18% and 40% (demerit goods). */
export const GST_RATES = [0, 0.25, 3, 5, 18, 40];
/** Rates removed on 22 Sep 2025 for almost everything; kept so older documents still open and print. */
export const OLD_GST_RATES = [12, 28];
export const GST_2_DATE = "2025-09-22";
/** Rate choices for a line: today's rates, plus an old rate if the line already uses one. */
export const rateChoices = (current?: number) => [...new Set([...GST_RATES, ...(current !== undefined && Number.isFinite(current) ? [current] : [])])].sort((a, b) => a - b);

/** First two characters of a GSTIN are the state code. Returns "" when it doesn't look like one. */
export function stateFromGstin(gstin: string | null | undefined): string {
  const g = (gstin ?? "").trim().toUpperCase();
  return /^\d{2}/.test(g) && GST_STATES.some((s) => s.code === g.slice(0, 2)) ? g.slice(0, 2) : "";
}

/** Format check only (15 characters); it does not prove the number is registered. */
export function validGstin(gstin: string): boolean {
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin.trim().toUpperCase());
}

export type ItemInput = {
  description: string;
  hsn?: string | null;
  qty: number;
  unit?: string | null;
  /** Price per unit in paise, before tax */
  rate: number;
  /** Line discount, percent */
  discountPct?: number;
  /** GST percent */
  gstRate: number;
};

export type LineTotals = {
  amount: number; // qty x rate
  discount: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
};

export type TaxMode = "intra" | "inter" | "none";

/** Same state (or no tax registration) = CGST + SGST; different state = IGST. */
export function taxMode(sellerState: string, placeOfSupply: string, registered = true): TaxMode {
  if (!registered) return "none";
  if (!sellerState || !placeOfSupply) return "intra";
  return sellerState === placeOfSupply ? "intra" : "inter";
}

const clampPct = (n: number) => (Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0);

export function calcLine(it: ItemInput, mode: TaxMode): LineTotals {
  const qty = Number.isFinite(it.qty) ? Math.max(0, it.qty) : 0;
  const rate = Number.isFinite(it.rate) ? Math.max(0, Math.round(it.rate)) : 0;
  const amount = Math.round(qty * rate);
  const discount = Math.round((amount * clampPct(it.discountPct ?? 0)) / 100);
  const taxable = amount - discount;
  const gst = mode === "none" ? 0 : clampPct(it.gstRate);
  const tax = Math.round((taxable * gst) / 100);
  let cgst = 0, sgst = 0, igst = 0;
  if (mode === "intra") { cgst = Math.floor(tax / 2); sgst = tax - cgst; }
  else if (mode === "inter") igst = tax;
  return { amount, discount, taxable, cgst, sgst, igst, total: taxable + cgst + sgst + igst };
}

export type TaxRow = { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number };

export type DocTotals = {
  lines: LineTotals[];
  subtotal: number; // sum of amounts before discount
  discount: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
  roundOff: number;
  total: number;
  taxRows: TaxRow[];
};

/** Totals for a whole document. The grand total is rounded to the nearest rupee, with the difference shown as round-off. */
export function calcDoc(items: ItemInput[], mode: TaxMode, opts: { roundToRupee?: boolean } = {}): DocTotals {
  const lines = items.map((it) => calcLine(it, mode));
  const sum = (k: keyof LineTotals) => lines.reduce((s, l) => s + l[k], 0);
  const taxable = sum("taxable"), cgst = sum("cgst"), sgst = sum("sgst"), igst = sum("igst");
  const exact = taxable + cgst + sgst + igst;
  const total = opts.roundToRupee === false ? exact : Math.round(exact / 100) * 100;

  const rows = new Map<string, TaxRow>();
  items.forEach((it, i) => {
    const hsn = (it.hsn ?? "").trim();
    const rate = mode === "none" ? 0 : clampPct(it.gstRate);
    const key = `${hsn}|${rate}`;
    const r = rows.get(key) ?? { hsn, rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    r.taxable += lines[i].taxable; r.cgst += lines[i].cgst; r.sgst += lines[i].sgst; r.igst += lines[i].igst;
    rows.set(key, r);
  });

  return {
    lines, subtotal: sum("amount"), discount: sum("discount"), taxable, cgst, sgst, igst,
    tax: cgst + sgst + igst, roundOff: total - exact, total, taxRows: [...rows.values()],
  };
}

// ── Formatting ───────────────────────────────────────────────────────────────

/** 123456789 paise -> "12,34,567.89" (Indian digit grouping). */
export function formatINR(paise: number, opts: { symbol?: boolean; decimals?: boolean } = {}): string {
  const neg = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const ps = String(abs % 100).padStart(2, "0");
  let s = String(rupees);
  if (s.length > 3) s = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + s.slice(-3);
  const body = opts.decimals === false ? s : `${s}.${ps}`;
  return `${neg ? "-" : ""}${opts.symbol === false ? "" : "₹"}${body}`;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) { parts.push(`${ONES[Math.floor(n / 100)]} Hundred`); n %= 100; }
  if (n >= 20) { parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : "")); }
  else if (n > 0) parts.push(ONES[n]);
  return parts.join(" ");
}

/** 123456 paise... pass paise. "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only" */
export function amountInWords(paise: number): string {
  const abs = Math.abs(Math.round(paise));
  let rupees = Math.floor(abs / 100);
  const ps = abs % 100;
  if (rupees === 0 && ps === 0) return "Rupees Zero Only";
  const groups: [number, string][] = [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"]];
  const words: string[] = [];
  for (const [size, label] of groups) {
    if (rupees >= size) { words.push(`${below1000(Math.floor(rupees / size))} ${label}`); rupees %= size; }
  }
  if (rupees > 0) words.push(below1000(rupees));
  const rupeeWords = words.join(" ");
  const out = [rupeeWords ? `Rupees ${rupeeWords}` : "", ps ? `${rupeeWords ? "and " : ""}${below1000(ps)} Paise` : ""].filter(Boolean).join(" ");
  return `${out} Only`;
}

/** Indian financial year of a date, e.g. 2026-11-14 -> "2026-27". */
export function financialYear(d: Date | string): string {
  const dt = typeof d === "string" ? new Date(d) : d;
  const y = dt.getFullYear(), start = dt.getMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** "₹ amount" typed by a person ("1,234.5") -> paise. Returns null when it isn't a number. */
export function parseRupees(v: string | number): number | null {
  const n = typeof v === "number" ? v : Number(String(v).replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
