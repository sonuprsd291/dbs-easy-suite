/** MCP tools: Accounts. The books can be read in full; what can be added is an expense, a vendor bill or a vendor. */
import * as dashboardRoute from "@/app/api/accounts/dashboard/route";
import * as metaRoute from "@/app/api/accounts/meta/route";
import * as reportsRoute from "@/app/api/accounts/reports/route";
import * as taxRoute from "@/app/api/accounts/tax/route";
import * as bankRoute from "@/app/api/accounts/bank/route";
import * as billsRoute from "@/app/api/accounts/bills/route";
import * as billRoute from "@/app/api/accounts/bills/[id]/route";
import * as vendorsRoute from "@/app/api/accounts/vendors/route";
import * as ledgerRoute from "@/app/api/accounts/ledger/route";
import * as listsRoute from "@/app/api/accounts/lists/route";
import { S, ToolError, byName, money, must, num, omit, paise, pick, str, today, top, type Ctx, type Row, type Tool } from "./kit";

type Acc = { id: string; name: string; code: string; type: string; sub: string; archived?: boolean };
const meta = async (ctx: Ctx) => must(await ctx.call(metaRoute.GET, "/api/accounts/meta")) as { role: string; accounts: Acc[]; vendors: { id: string; name: string }[] };
const billUrl = (ctx: Ctx, b: Row) => `${ctx.origin}/accounts/expenses/${b.id}`;
const BILL_MONEY = ["taxable", "cgst", "sgst", "igst", "total", "paid", "due", "amount", "tds"];
const billOut = (ctx: Ctx, b: Row) => ({ ...(money(pick(b, ["id", "kind", "number", "billNo", "vendorName", "date", "dueDate", "status", "overdue", "total", "paid", "due"]), BILL_MONEY) as Row), url: billUrl(ctx, b) });
const DATES = { from: S.str("Start date YYYY-MM-DD (default the start of this financial year)"), to: S.str("End date YYYY-MM-DD (default today)") };
/** What to call each report, and every amount in it */
const REPORTS: Record<string, { type: string; money: string[] }> = {
  profit_and_loss: { type: "pl", money: ["amount", "grossProfit", "operatingProfit", "netProfit", "totalIncome", "totalExpenses"] },
  balance_sheet: { type: "bs", money: ["amount", "retainedEarnings", "currentProfit", "totalAssets", "totalLiabilities", "totalEquity"] },
  trial_balance: { type: "tb", money: ["debit", "credit"] },
  cash_flow: { type: "cf", money: ["amount", "opening", "closing", "netOperating", "netInvesting", "netFinancing"] },
  receivables: { type: "ar", money: ["due", "buckets", "total"] },
  payables: { type: "aging", money: ["due", "buckets", "total"] },
  customer_balances: { type: "customers", money: ["debit", "credit", "balance"] },
  vendor_balances: { type: "vendors", money: ["debit", "credit", "balance"] },
  purchases: { type: "purchases", money: ["taxable", "total", "amount"] },
  general_ledger: { type: "gl", money: ["opening", "debit", "credit", "closing"] },
};

export const ACCOUNTS_TOOLS: Tool[] = [
  {
    name: "accounts_summary", title: "Accounts summary", app: "accounts", readOnly: true,
    description: "The books at a glance for this financial year: bank and cash balances, receivables, payables, income, expenses and profit, month by month cash flow, top expenses, GST and TDS due. For accountants and viewers.",
    input: S.obj({}),
    run: async (ctx) => {
      const d = must(await ctx.call(dashboardRoute.GET, "/api/accounts/dashboard")) as Row;
      // `income` and `expenses` are amounts here and in each month
      return money(omit(d, ["sysKey"]), ["balance", "total", "buckets", "cashflow", "income", "expense", "expenses", "incoming", "outgoing", "cash", "profit", "amount", "gstDue", "tdsPayable"]);
    },
  },
  {
    name: "accounts_report", title: "Accounts report", app: "accounts", readOnly: true,
    description: "A report from the books: profit and loss, balance sheet, trial balance, cash flow, receivables or payables by age, balance per customer or vendor, purchases by vendor and category, or the general ledger summary. For accountants and viewers.",
    input: S.obj({ report: S.str("Which report", { enum: Object.keys(REPORTS) }), ...DATES }, ["report"]),
    run: async (ctx, a) => {
      const r = Object.hasOwn(REPORTS, str(a.report)) ? REPORTS[str(a.report)] : null;
      if (!r) throw new ToolError(`Unknown report. Choose from: ${Object.keys(REPORTS).join(", ")}`);
      return money(omit(must(await ctx.call(reportsRoute.GET, "/api/accounts/reports", { query: { type: r.type, from: str(a.from), to: str(a.to) } })), ["sysKey"]), r.money);
    },
  },
  {
    name: "gst_tds_summary", title: "GST and TDS", app: "accounts", readOnly: true,
    description: "GST for a month (tax on sales, input credit, what's left to pay after set-off) and TDS deducted, deposited and payable this financial year. For accountants and viewers.",
    input: S.obj({ month: S.str("GST month YYYY-MM (default this month)") }),
    run: async (ctx, a) => {
      const r = omit(must(await ctx.call(taxRoute.GET, "/api/accounts/tax", { query: { month: str(a.month) } })), ["pan"]) as { gst: Row; tds: Row };
      return { gst: money(r.gst, ["taxableOut", "taxableIn", "output", "input", "blockedItc", "owed", "credit", "amount", "cash", "cashTotal", "carryForward"]), tds: money(r.tds, ["amount", "tds", "taxable", "paid", "payable", "receivable"]) };
    },
  },
  {
    name: "list_bank_accounts", title: "Bank and cash accounts", app: "accounts", readOnly: true,
    description: "Bank and cash accounts with their balance in the books and how much of each imported statement is matched. For accountants and viewers.",
    input: S.obj({}),
    run: async (ctx) => (must(await ctx.call(bankRoute.GET, "/api/accounts/bank")) as { accounts: Row[] }).accounts.map((a) => ({ ...(money(pick(a, ["id", "code", "name", "sub", "bankName", "balance"]), ["balance"]) as Row), statement: a.recon })),
  },
  {
    name: "list_chart_of_accounts", title: "Chart of accounts", app: "accounts", readOnly: true,
    description: "The accounts in the books (ids, names, types). Use it to pick the category and paid-from account for an expense, or the account for a ledger.",
    input: S.obj({ type: S.str("Only this type", { enum: ["asset", "liability", "equity", "income", "expense"] }) }),
    run: async (ctx, a) => (await meta(ctx)).accounts.filter((x) => !x.archived && (!a.type || x.type === a.type)).map((x) => pick(x, ["id", "code", "name", "type", "sub"])),
  },
  {
    name: "account_ledger", title: "Account ledger", app: "accounts", readOnly: true,
    description: "The statement of one account: opening balance, each entry with a running balance, closing balance. Balances are debit minus credit. For accountants and viewers.",
    input: S.obj({ account: S.str("Account name or id"), party: S.str("Only entries with this customer or vendor (exact name)"), ...DATES }, ["account"]),
    run: async (ctx, a) => {
      const acc = byName((await meta(ctx)).accounts, str(a.account), "account");
      const r = must(await ctx.call(ledgerRoute.GET, "/api/accounts/ledger", { query: { accountId: acc.id, from: str(a.from), to: str(a.to), party: str(a.party) } })) as Row & { rows: Row[] };
      const n = r.rows.length;
      // Balances are debit minus credit, so what's owed shows as a negative
      return { account: pick(acc, ["id", "name", "code", "type"]), ...(money({ ...pick(r, ["from", "to", "party", "opening", "closing", "debit", "credit"]), entries: r.rows.slice(-500).map((l) => pick(l, ["date", "kind", "number", "narration", "memo", "partyName", "against", "debit", "credit", "balance", "journalId"])) }, ["opening", "closing", "debit", "credit", "balance"]) as Row), ...(n > 500 ? { note: `Only the last 500 of ${n} entries: use a shorter period for the rest` } : {}) };
    },
  },
  {
    name: "list_payments", title: "Payments made or received", app: "accounts", readOnly: true,
    description: "Money paid to vendors, or received from customers, in a period. For accountants and viewers.",
    input: S.obj({ direction: S.str("Which way the money went", { enum: ["made", "received"] }), from: S.str("Start date YYYY-MM-DD"), to: S.str("End date YYYY-MM-DD"), limit: S.limit(100, 500) }, ["direction"]),
    run: async (ctx, a) => {
      const r = must(await ctx.call(listsRoute.GET, "/api/accounts/lists", { query: { type: `payments-${a.direction === "received" ? "received" : "made"}`, from: str(a.from), to: str(a.to) } })) as { rows: Row[] };
      const t = top(r.rows, a.limit, 100, 500);
      return { total: t.total, payments: money(t.rows, ["amount", "tds"]) };
    },
  },
  {
    name: "list_bills", title: "List bills and expenses", app: "accounts", readOnly: true,
    description: "Vendor bills and expenses, newest first, with what's still to pay. Staff see only the expenses they added.",
    input: S.obj({ kind: S.str("bill (to pay later) or expense (already paid)", { enum: ["bill", "expense"] }), status: S.str("Status", { enum: ["open", "partial", "paid", "void", "overdue"] }), query: S.str("Match the number or vendor"), vendor_id: S.str("Only this vendor's"), from: S.str("Start date YYYY-MM-DD"), to: S.str("End date YYYY-MM-DD"), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const overdue = a.status === "overdue";
      const r = must(await ctx.call(billsRoute.GET, "/api/accounts/bills", { query: { kind: str(a.kind), status: overdue ? undefined : str(a.status), q: str(a.query), vendorId: str(a.vendor_id), from: str(a.from), to: str(a.to) } })) as { bills: Row[] };
      const t = top(overdue ? r.bills.filter((b) => b.overdue) : r.bills, a.limit, 50, 200);
      return { total: t.total, bills: t.rows.map((b) => billOut(ctx, b)) };
    },
  },
  {
    name: "get_bill", title: "Get a bill or expense", app: "accounts", readOnly: true,
    description: "One vendor bill or expense with its lines, GST, TDS and payments.",
    input: S.obj({ bill_id: S.str("The bill's or expense's id") }, ["bill_id"]),
    run: async (ctx, a) => {
      const id = str(a.bill_id), b = must(await ctx.call(billRoute.GET, `/api/accounts/bills/${id}`, { params: { id } })) as Row & { items: Row[]; payments: Row[] };
      const names = new Map((await meta(ctx)).accounts.map((x) => [x.id, x.name]));
      return { ...billOut(ctx, b), ...(money({ ...pick(b, ["vendorId", "vendorGstin", "taxable", "cgst", "sgst", "igst", "claimItc", "tdsSection", "tdsRate", "notes"]),
        items: b.items.map((i) => ({ ...pick(i, ["description", "amount", "gstRate"]), account: names.get(String(i.accountId)) })), payments: b.payments.map((p) => pick(p, ["date", "amount", "tds", "reference", "accountName"])) }, BILL_MONEY) as Row), attachments: (b.attachments as Row[] ?? []).map((f) => f.name) };
    },
  },
  {
    name: "add_expense", title: "Add an expense or bill", app: "accounts", readOnly: false,
    description: "Record an expense that's already paid, or a vendor bill to pay later (accountants only). It goes into the books straight away. Amounts are before GST; account names are in list_chart_of_accounts.",
    input: S.obj({
      kind: S.str("expense (already paid, default) or bill (to pay later)", { enum: ["expense", "bill"] }), date: S.str("YYYY-MM-DD (default today)"),
      vendor: S.str("Vendor name or id. A bill needs one; a new name is kept on this entry only"), bill_no: S.str("The vendor's bill number"), due_date: S.str("When a bill is due, YYYY-MM-DD"), vendor_gstin: S.str("Vendor GSTIN, needed to claim GST input credit"),
      paid_from: S.str("For an expense: the cash, bank or card account it was paid from (name or id)"),
      items: S.list(S.obj({ description: S.str("What it was"), account: S.str("Expense category: account name or id"), amount_rupees: S.num("Amount in rupees, before GST"), gst_rate: S.num("GST % (default 0)") }, ["description", "account", "amount_rupees"]), "What was bought", { minItems: 1 }),
      notes: S.str("Notes"),
    }, ["items"]),
    run: async (ctx, a) => {
      const m = await meta(ctx), live = m.accounts.filter((x) => !x.archived), kind = a.kind === "bill" ? "bill" : "expense";
      const vendor = str(a.vendor), known = m.vendors.find((v) => v.id === vendor || v.name.toLowerCase() === vendor.toLowerCase());
      if (kind === "expense" && !str(a.paid_from)) throw new ToolError(`Say what it was paid from: ${live.filter((x) => ["bank", "cash", "credit_card"].includes(x.sub)).map((x) => x.name).join(", ")}`);
      const items = (Array.isArray(a.items) ? a.items : []) as Row[];
      const b = must(await ctx.call(billsRoute.POST, "/api/accounts/bills", { method: "POST", body: {
        kind, date: str(a.date) || today(), dueDate: kind === "bill" ? str(a.due_date) || undefined : undefined, vendorId: known?.id, vendorName: vendor, vendorGstin: str(a.vendor_gstin) || undefined, billNo: str(a.bill_no) || undefined,
        paidFromAccountId: kind === "expense" ? byName(live, str(a.paid_from), "account").id : undefined, notes: str(a.notes) || undefined,
        items: items.map((i) => ({ description: str(i.description), accountId: byName(live, str(i.account), "account").id, amount: paise(i.amount_rupees, "Each amount"), gstRate: num(i.gst_rate) ?? 0 })),
      } })) as Row;
      return { created: true, ...billOut(ctx, b) };
    },
  },
  {
    name: "list_vendors", title: "List vendors", app: "accounts", readOnly: true,
    description: "Vendors with contact details, GSTIN and usual TDS. For accountants and viewers.",
    input: S.obj({ query: S.str("Text to match"), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(vendorsRoute.GET, "/api/accounts/vendors", { query: { q: str(a.query) } })) as { vendors: Row[] };
      const t = top(r.vendors.filter((v) => !v.archived), a.limit, 50, 200);
      return { total: t.total, vendors: t.rows.map((v) => ({ ...pick(v, ["id", "name", "gstin", "phone", "email", "address", "state", "tdsSection", "tdsRate"]), url: `${ctx.origin}/accounts/vendors/${v.id}` })) };
    },
  },
  {
    name: "create_vendor", title: "Add a vendor", app: "accounts", readOnly: false,
    description: "Add a vendor (supplier) to Accounts. For accountants.",
    input: S.obj({ name: S.str("Vendor name"), gstin: S.str("GSTIN"), phone: S.str("Phone"), email: S.str("Email"), address: S.str("Address") }, ["name"]),
    run: async (ctx, a) => {
      const v = must(await ctx.call(vendorsRoute.POST, "/api/accounts/vendors", { method: "POST", body: pick(a, ["name", "gstin", "phone", "email", "address"]) })) as Row;
      return { created: true, id: v.id, name: v.name, url: `${ctx.origin}/accounts/vendors/${v.id}` };
    },
  },
];
