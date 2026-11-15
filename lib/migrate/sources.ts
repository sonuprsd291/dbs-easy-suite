/**
 * The accounting software we migrate from, what to export from each, and how their account
 * groups/types map onto our chart. Pure: used by the screens and the importer.
 */
import type { AcType } from "@/lib/accounts-db";

export type SourceId = "tally" | "zoho" | "busy" | "quickbooks" | "vyapar" | "marg" | "other";

export type Source = { id: SourceId; label: string; blurb: string; accept: string; steps: string[] };

export const SOURCES: Source[] = [
  { id: "tally", label: "Tally Prime / Tally ERP 9", blurb: "Ledgers, groups, GSTIN and bill-wise outstandings", accept: ".xml,.xlsx,.csv", steps: [
    "Masters: Gateway of Tally → Export (Alt+E) → Masters → All Masters, format XML. This brings every ledger with its group, GSTIN, PAN and address.",
    "Trial Balance as on your switch-over date: Display More Reports → Trial Balance → Alt+F5 (Detailed) → set the period to end on the day before switching → Export, format Excel or XML.",
    "Optional, unpaid bills party-wise: Display More Reports → Statements of Accounts → Outstandings → Receivables, then Payables → Export, format Excel.",
  ] },
  { id: "zoho", label: "Zoho Books", blurb: "Chart of accounts, contacts and unpaid invoices/bills", accept: ".csv,.xlsx", steps: [
    "Chart of accounts: Accountant → Chart of Accounts → ⋮ → Export, CSV.",
    "Trial balance as on the day before switching: Reports → Trial Balance → set the date → Export → CSV.",
    "Customers and Vendors: Sales → Customers → ⋮ → Export Customers (CSV); Purchases → Vendors → Export Vendors (CSV).",
    "Unpaid invoices and bills: Sales → Invoices, filter Unpaid → Export (CSV); Purchases → Bills, filter Unpaid → Export (CSV).",
  ] },
  { id: "busy", label: "BUSY", blurb: "Account master, trial balance and outstandings", accept: ".xlsx,.csv", steps: [
    "Account list: Administration → Masters → Account → List, then export to Excel (it shows each account with its group and opening balance).",
    "Trial Balance as on the day before switching: Display → Trial Balance → Detailed → export to Excel.",
    "Optional: Display → Outstanding Analysis → Bill-wise Receivables / Payables → export to Excel.",
  ] },
  { id: "quickbooks", label: "QuickBooks", blurb: "Accounts, trial balance, customers, vendors, open invoices and bills", accept: ".xlsx,.csv", steps: [
    "Chart of accounts: Accounting → Chart of accounts → Run report → Export to Excel.",
    "Trial balance as on the day before switching: Reports → Trial Balance → set the date → Export to Excel.",
    "Customers and Vendors: Sales → Customers → Export (Excel); Expenses → Vendors → Export.",
    "Open Invoices and Unpaid Bills reports → Export to Excel.",
  ] },
  { id: "vyapar", label: "Vyapar", blurb: "Parties with balances, trial balance", accept: ".xlsx,.csv", steps: [
    "Parties: Reports → All Parties → Excel export (has receivable and payable balance per party, GSTIN, phone).",
    "Trial balance: Reports → Trial Balance Report → set the date → Excel export.",
    "Optional: Reports → Sale/Purchase with Payment Status Unpaid → Excel export.",
  ] },
  { id: "marg", label: "Marg ERP", blurb: "Ledger list and trial balance", accept: ".xlsx,.csv", steps: [
    "Ledger list with groups: Masters → Ledger → List → export to Excel.",
    "Trial Balance as on the day before switching: Reports → Final Results → Trial Balance → export to Excel.",
    "Optional: Outstanding → Party-wise Receivable / Payable → export to Excel.",
  ] },
  { id: "other", label: "Excel / other software", blurb: "Any CSV or Excel; or fill in our templates", accept: ".xlsx,.csv,.xml", steps: [
    "Export a trial balance (account name, group or type, debit, credit) as on the day before switching.",
    "Export customer and vendor lists with their balances, and unpaid invoices and bills if you have them.",
    "Or download our templates below, fill them in and upload them.",
  ] },
];

/** What a file holds, worked out from its columns (the person can correct it). */
export type FileKind = "accounts" | "customers" | "vendors" | "parties" | "invoices" | "bills" | "ignore";
export const FILE_KINDS: { id: FileKind; label: string }[] = [
  { id: "accounts", label: "Accounts / trial balance" }, { id: "customers", label: "Customers" }, { id: "vendors", label: "Vendors" },
  { id: "parties", label: "Parties (customers and vendors)" }, { id: "invoices", label: "Unpaid invoices" }, { id: "bills", label: "Unpaid bills" },
  { id: "ignore", label: "Skip this file" },
];

/** Templates for "Excel / other software". */
export const TEMPLATES: { file: string; label: string; rows: string[][] }[] = [
  { file: "accounts.csv", label: "Accounts with balances", rows: [["Account name", "Group", "Debit", "Credit"], ["HDFC Bank", "Bank Accounts", "250000", ""], ["Cash", "Cash-in-Hand", "12000", ""], ["Capital Account", "Capital Account", "", "500000"], ["Furniture", "Fixed Assets", "80000", ""]] },
  { file: "customers.csv", label: "Customers", rows: [["Name", "GSTIN", "Email", "Phone", "Address", "City", "State", "Pincode", "Balance"], ["Sharma Traders", "27AAPFU0939F1ZV", "accounts@sharma.in", "9820000000", "12 MG Road", "Pune", "Maharashtra", "411001", "45000"]] },
  { file: "vendors.csv", label: "Vendors", rows: [["Name", "GSTIN", "PAN", "Email", "Phone", "Address", "Balance"], ["CA Mehta & Co", "", "AABFM1234K", "office@mehta.in", "9811111111", "Delhi", "11800"]] },
  { file: "unpaid-invoices.csv", label: "Unpaid invoices", rows: [["Invoice number", "Invoice date", "Due date", "Customer name", "Total", "Balance due"], ["INV-0412", "15/03/2026", "14/04/2026", "Sharma Traders", "59000", "45000"]] },
  { file: "unpaid-bills.csv", label: "Unpaid bills", rows: [["Bill number", "Bill date", "Due date", "Vendor name", "Total", "Balance due"], ["MC/77", "20/03/2026", "19/04/2026", "CA Mehta & Co", "11800", "11800"]] },
];

// ── Mapping their groups/types to ours ───────────────────────────────────────

export type Mapped = { type: AcType; sub: string; party?: "customer" | "vendor"; sys?: string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9&]+/g, " ").trim();

/** Tally's (and BUSY's / Marg's, which follow it) built-in groups. */
const GROUPS: [RegExp, Mapped][] = [
  [/^sundry debtors?$|^debtors$|^trade receivables?$|^accounts? receivable/, { type: "asset", sub: "receivable", party: "customer" }],
  [/^sundry creditors?$|^creditors$|^trade payables?$|^accounts? payable/, { type: "liability", sub: "payable", party: "vendor" }],
  [/^bank accounts?$|^bank$/, { type: "asset", sub: "bank" }],
  [/^bank od|^bank occ|overdraft/, { type: "liability", sub: "loan" }],
  [/^cash in hand$|^cash$/, { type: "asset", sub: "cash" }],
  [/^credit card/, { type: "liability", sub: "credit_card" }],
  [/^duties & taxes$|^duties and taxes$|^output tax|^tax payable/, { type: "liability", sub: "tax" }],
  [/^input tax|^gst input|^input credit/, { type: "asset", sub: "tax" }],
  [/^capital account$|^capital$|^equity$|^owner|^partners? capital|^share capital/, { type: "equity", sub: "equity" }],
  [/^reserves & surplus$|^reserves and surplus$|^retained earnings|^profit & loss a c$|^profit and loss/, { type: "equity", sub: "equity" }],
  [/^secured loans$|^unsecured loans$|^loans liability$|^loans \(liability\)$|^long term liabilit|^long term loan/, { type: "liability", sub: "loan" }],
  [/^current liabilities$|^other current liabilit|^provisions$/, { type: "liability", sub: "current" }],
  [/^current assets$|^other current assets?$|^deposits asset$|^deposits$|^loans & advances asset$|^loans and advances|^advances/, { type: "asset", sub: "current" }],
  [/^stock in hand$|^stock$|^inventory|^closing stock$|^opening stock$/, { type: "asset", sub: "stock" }],
  [/^fixed assets?$|^property plant|^non current assets?$/, { type: "asset", sub: "fixed" }],
  [/^investments?$|^misc expenses asset$|^branch divisions$|^other assets?$|^non current investments/, { type: "asset", sub: "other" }],
  [/^suspense/, { type: "liability", sub: "other" }],
  [/^sales accounts?$|^sales$|^income$|^revenue|^operating income/, { type: "income", sub: "sales" }],
  [/^direct incomes?$|^indirect incomes?$|^other income/, { type: "income", sub: "other" }],
  [/^purchase accounts?$|^purchases?$|^cost of goods sold$|^cogs$|^direct expenses?$|^cost of sales/, { type: "expense", sub: "cogs" }],
  [/^indirect expenses?$|^expenses?$|^operating expenses?$|^administrative/, { type: "expense", sub: "expense" }],
  [/^other expenses?$|^depreciation/, { type: "expense", sub: "other" }],
];

/** Zoho Books and QuickBooks account types. */
const TYPES: [RegExp, Mapped][] = [
  [/^accounts receivable|^a r$|accounts receivable \(a r\)/, { type: "asset", sub: "receivable", party: "customer" }],
  [/^accounts payable|^a p$|accounts payable \(a p\)/, { type: "liability", sub: "payable", party: "vendor" }],
  [/^bank$/, { type: "asset", sub: "bank" }], [/^cash$/, { type: "asset", sub: "cash" }],
  [/^credit card$/, { type: "liability", sub: "credit_card" }],
  [/^input tax$/, { type: "asset", sub: "tax" }], [/^output tax$/, { type: "liability", sub: "tax" }],
  [/^other current asset|^current asset/, { type: "asset", sub: "current" }],
  [/^stock$|^inventory/, { type: "asset", sub: "stock" }],
  [/^fixed asset/, { type: "asset", sub: "fixed" }],
  [/^other asset|^intangible|^non current asset|^payment clearing/, { type: "asset", sub: "other" }],
  [/^other current liabilit|^current liabilit/, { type: "liability", sub: "current" }],
  [/^long term liabilit|^non current liabilit|^loan/, { type: "liability", sub: "loan" }],
  [/^other liabilit/, { type: "liability", sub: "other" }],
  [/^equity|^owner s equity/, { type: "equity", sub: "equity" }],
  [/^income$|^sales$|^revenue/, { type: "income", sub: "sales" }],
  [/^other income/, { type: "income", sub: "other" }],
  [/^cost of goods sold|^cost of sales/, { type: "expense", sub: "cogs" }],
  [/^expenses?$/, { type: "expense", sub: "expense" }],
  [/^other expense/, { type: "expense", sub: "other" }],
];

/** Known accounts that are the same as one the books keep for themselves. */
const SYS_NAMES: [RegExp, string, AcType][] = [
  [/^(cash|cash in hand|petty cash)$/, "cash", "asset"],
  [/^(output )?cgst( payable| output)?$|^cgst output/, "out_cgst", "liability"],
  [/^(output )?sgst( payable| output)?$|^sgst output|^(output )?utgst$/, "out_sgst", "liability"],
  [/^(output )?igst( payable| output)?$|^igst output/, "out_igst", "liability"],
  [/^input cgst|^cgst input|^cgst receivable/, "in_cgst", "asset"],
  [/^input sgst|^sgst input|^sgst receivable|^input utgst/, "in_sgst", "asset"],
  [/^input igst|^igst input|^igst receivable/, "in_igst", "asset"],
  [/^tds payable$|^tds$|^tds on .*payable/, "tds_pay", "liability"],
  [/^tds receivable$|^tds deducted by customers|^tds recoverable/, "tds_recv", "asset"],
  [/^(owner s )?capital( account)?$|^owner s equity$|^proprietor s capital$/, "capital", "equity"],
  [/^drawings?$/, "drawings", "equity"],
  [/^sales?( account)?s?$|^sales gst$|^sales local$/, "sales", "income"],
  [/^round(ed)? ?off$|^rounding off$/, "roundoff", "income"],
  [/^bank charges$|^bank fees and charges$/, "bank_charges", "expense"],
];

/** Control lines that stand for all customers / all vendors (or the balancing figure), not a single account. */
const CONTROL: [RegExp, Mapped][] = [
  [/^(accounts? receivables?|sundry debtors|trade receivables|debtors)( a r)?$/, { type: "asset", sub: "receivable", sys: "ar" }],
  [/^(accounts? payables?|sundry creditors|trade payables|creditors)( a p)?$/, { type: "liability", sub: "payable", sys: "ap" }],
  [/^opening balance (equity|offset|adjustments?)$|^difference in opening balances?$|^opening bal(ance)? difference$/, { type: "equity", sub: "equity", sys: "opening" }],
];

/** Our type for one of their accounts: from its group/type, then from words in its name. */
export function mapAccount(name: string, group: string, groupChain: string[] = []): Mapped & { guessed: boolean } {
  const n = norm(name);
  for (const [re, m] of CONTROL) if (re.test(n)) return { ...m, guessed: false };
  for (const g of [group, ...groupChain].filter(Boolean)) {
    const k = norm(g);
    for (const [re, m] of [...TYPES, ...GROUPS]) if (re.test(k)) return finish(n, m, false);
  }
  // No usable group: guess from the name
  const by: [RegExp, Mapped][] = [
    [/\bbank\b|\bhdfc\b|\bicici\b|\bsbi\b|\baxis\b|\bkotak\b|current a c|savings a c/, { type: "asset", sub: "bank" }],
    [/\bcash\b/, { type: "asset", sub: "cash" }],
    [/\b(c|s|i|ut)gst\b|\bgst\b|\btds\b|\btcs\b|professional tax/, { type: "liability", sub: "tax" }],
    [/capital|drawing|reserve|retained|equity|surplus/, { type: "equity", sub: "equity" }],
    [/\bloan\b|\bod\b|overdraft/, { type: "liability", sub: "loan" }],
    [/payable|outstanding|creditor|provision/, { type: "liability", sub: "current" }],
    [/receivable|debtor|advance|deposit|prepaid/, { type: "asset", sub: "current" }],
    [/stock|inventory/, { type: "asset", sub: "stock" }],
    [/furniture|equipment|computer|vehicle|machinery|building|land|plant/, { type: "asset", sub: "fixed" }],
    [/^sales|revenue|income|commission received|interest received|discount received/, { type: "income", sub: "other" }],
    [/purchase|freight inward|carriage inward|wages/, { type: "expense", sub: "cogs" }],
    [/expense|rent|salary|salaries|electricity|telephone|internet|travel|printing|repair|insurance|fees|charges|depreciation|audit|conveyance|postage|advertis/, { type: "expense", sub: "expense" }],
  ];
  for (const [re, m] of by) if (re.test(n)) return finish(n, m, true);
  return finish(n, { type: "expense", sub: "expense" }, true);
}

function finish(n: string, m: Mapped, guessed: boolean): Mapped & { guessed: boolean } {
  let out: Mapped = { ...m };
  for (const [re, sys, type] of SYS_NAMES) if (re.test(n) && (type === m.type || m.sub === "tax" || guessed)) { out = { ...out, type, sys, sub: out.sub }; break; }
  // A GST/TDS ledger named "Input …" under Duties & Taxes is still input credit
  if (out.type === "liability" && out.sub === "tax" && /^input|input$/.test(n)) out = { ...out, type: "asset", sub: "tax" };
  if (out.sys && out.type !== m.type) out.sub = out.type === "asset" ? (out.sys === "cash" ? "cash" : out.sys.startsWith("in_") ? "tax" : "current") : out.type === "liability" ? "tax" : out.type === "equity" ? "equity" : out.type === "income" ? (out.sys === "sales" ? "sales" : "other") : "expense";
  return { ...out, guessed };
}

/** Group names that are totals, not accounts, when they show up as rows of a detailed trial balance. */
export const GROUP_ROW = /^(branch \/ divisions|capital account|current assets|current liabilities|direct expenses|direct incomes|fixed assets|indirect expenses|indirect incomes|investments|loans \(liability\)|misc\. expenses \(asset\)|purchase accounts|sales accounts|suspense a\/c|bank accounts|bank od a\/c|cash-in-hand|deposits \(asset\)|duties & taxes|loans & advances \(asset\)|provisions|reserves & surplus|secured loans|stock-in-hand|sundry creditors|sundry debtors|unsecured loans|grand total|total|difference in opening balances|closing stock|current period|less: closing stock)$/i;
