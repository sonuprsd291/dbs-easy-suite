/** MCP tools for DBS Easy Accounts: the books, expenses and bills, vendors, reports and account statements. */
import { S, ToolError, findOne, isDate, limitOf, must, num, pick, rupees, str, toRupees, type Ctx, type Tool } from "./shared";

import * as dashboardRoute from "@/app/api/accounts/dashboard/route";
import * as billsRoute from "@/app/api/accounts/bills/route";
import * as billRoute from "@/app/api/accounts/bills/[id]/route";
import * as vendorsRoute from "@/app/api/accounts/vendors/route";
import * as reportsRoute from "@/app/api/accounts/reports/route";
import * as ledgerRoute from "@/app/api/accounts/ledger/route";
import * as chartRoute from "@/app/api/accounts/chart/route";

type Account = { id: string; code: string; name: string; type: string; sub: string; archived: boolean; balance: number; description?: string | null };
type Bill = Record<string, unknown> & { id: string; kind: string; number: string; vendorName: string; total: number; paid: number; due: number; status: string; items: Record<string, unknown>[] };

async function chart(ctx: Ctx) { return (must(await ctx.call(chartRoute.GET, "/api/accounts/chart")) as { accounts: Account[] }).accounts.filter((a) => !a.archived); }
const accountOf = (list: Account[], v: string) => findOne(list, v, "account", (a) => [a.name, a.code]);
const billOut = (ctx: Ctx, b: Bill) => ({
  id: b.id, kind: b.kind, number: b.number, vendor: b.vendorName, ...pick(b, ["billNo", "date", "dueDate", "status", "overdue", "tdsSection"]),
  total_rupees: rupees(b.total), paid_rupees: rupees(b.paid), due_rupees: rupees(b.due ?? Math.max(0, b.total - b.paid)),
  url: `${ctx.origin}/accounts/${b.kind === "bill" ? "bills" : `expenses/${b.id}`}`,
});

export const ACCOUNTS_TOOLS: Tool[] = [
  {
    name: "accounts_overview", title: "Accounts overview", app: "accounts", readOnly: true,
    description: "The books at a glance for this financial year: bank and cash balances, receivables and payables with ageing, income, expenses and profit, month by month, GST and TDS due. Amounts in rupees.",
    input: S.obj({}),
    run: async (ctx) => {
      const d = toRupees(must(await ctx.call(dashboardRoute.GET, "/api/accounts/dashboard")) as Record<string, unknown>);
      return { ...pick(d, ["today", "fy", "money", "receivables", "payables", "cashflow", "income", "expenses", "profit", "topExpenses", "gstDue", "gstMonth", "tdsPayable", "months"]), url: `${ctx.origin}/accounts` };
    },
  },
  {
    name: "accounts_report", title: "Financial report", app: "accounts", readOnly: true,
    description: "A report from the books, amounts in rupees: profit & loss (pl), balance sheet (bs), trial balance (tb), cash flow (cf), payables ageing (aging), receivables ageing (ar), customer or vendor balances, purchases summary. Defaults to this financial year to date.",
    input: S.obj({
      type: S.str("pl, bs, tb, cf, aging, ar, customers, vendors or purchases", { enum: ["pl", "bs", "tb", "cf", "aging", "ar", "customers", "vendors", "purchases"] }),
      from: S.date("Period start (pl, cf, purchases)"), to: S.date("Period end"), as_of: S.date("Balance date (bs, tb, aging, ar, customers, vendors)"),
    }, ["type"]),
    run: async (ctx, a) => {
      for (const k of ["from", "to", "as_of"]) if (str(a[k]) && !isDate(str(a[k]))) throw new ToolError(`${k} must be YYYY-MM-DD`);
      const r = must(await ctx.call(reportsRoute.GET, "/api/accounts/reports", { query: { type: str(a.type), from: str(a.from) || undefined, to: str(a.to) || undefined, asOf: str(a.as_of) || undefined } })) as Record<string, unknown>;
      return { report: str(a.type), amounts: "rupees", ...toRupees(r), url: `${ctx.origin}/accounts/reports` };
    },
  },
  {
    name: "list_bills", title: "Expenses and vendor bills", app: "accounts", readOnly: true,
    description: "Expenses (paid when recorded) and vendor bills (payable later) with status and amounts in rupees. Staff see only their own expenses.",
    input: S.obj({
      kind: S.str("expense or bill (default both)", { enum: ["expense", "bill"] }),
      status: S.str("open, partial, paid or void", { enum: ["open", "partial", "paid", "void"] }),
      vendor: S.str("Vendor id or name"), from: S.date("From"), to: S.date("To"), query: S.str("Number, bill no. or vendor"),
      limit: S.int("Max results (default 25, max 100)", { minimum: 1, maximum: 100 }),
    }),
    run: async (ctx, a) => {
      const query: Record<string, string | undefined> = { kind: str(a.kind) || undefined, status: str(a.status) || undefined, from: isDate(a.from) ? a.from : undefined, to: isDate(a.to) ? a.to : undefined, q: str(a.query) || undefined };
      if (str(a.vendor)) {
        const v = (must(await ctx.call(vendorsRoute.GET, "/api/accounts/vendors")) as { vendors: { id: string; name: string }[] }).vendors;
        query.vendorId = findOne(v, str(a.vendor), "vendor", (x) => [x.name]).id;
      }
      const r = must(await ctx.call(billsRoute.GET, "/api/accounts/bills", { query })) as { bills: Bill[] };
      const total = r.bills.reduce((s, b) => s + b.total, 0), due = r.bills.reduce((s, b) => s + (b.due ?? 0), 0);
      return { total: r.bills.length, sum_rupees: rupees(total), due_rupees: rupees(due), bills: r.bills.slice(0, limitOf(a.limit, 25)).map((b) => billOut(ctx, b)) };
    },
  },
  {
    name: "get_bill", title: "Get an expense or bill", app: "accounts", readOnly: true,
    description: "One expense or vendor bill with its lines (what each was for), GST, TDS and payments. Amounts in rupees.",
    input: S.obj({ bill_id: S.str("The expense or bill id") }, ["bill_id"]),
    run: async (ctx, a) => {
      const id = str(a.bill_id);
      const [b, accounts] = await Promise.all([must(await ctx.call(billRoute.GET, `/api/accounts/bills/${id}`, { params: { id } })) as Bill, chart(ctx)]);
      const names = new Map(accounts.map((x) => [x.id, x.name]));
      return { ...billOut(ctx, b), ...pick(b, ["vendorGstin", "placeOfSupply", "claimItc", "tdsRate", "notes"]),
        taxable_rupees: rupees(Number(b.taxable) || 0), gst_rupees: rupees((Number(b.cgst) || 0) + (Number(b.sgst) || 0) + (Number(b.igst) || 0)),
        paid_from: b.paidFromAccountId ? names.get(String(b.paidFromAccountId)) ?? null : undefined,
        lines: (b.items ?? []).map((i) => ({ description: i.description || undefined, account: names.get(String(i.accountId)) ?? i.accountId, amount_rupees: rupees(Number(i.amount) || 0), gst_rate: i.gstRate })),
        payments: ((b.payments as Record<string, unknown>[]) ?? []).map((p) => ({ date: p.date, amount_rupees: rupees(Number(p.amount) || 0), tds_rupees: rupees(Number(p.tds) || 0), from: p.accountName, reference: p.reference ?? undefined })) };
    },
  },
  {
    name: "list_vendors", title: "Vendors", app: "accounts", readOnly: true,
    description: "Vendors and suppliers with how much is owed to each (rupees).",
    input: S.obj({ query: S.str("Text to match in the name"), limit: S.int("Max results (default 50, max 200)", { minimum: 1, maximum: 200 }) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(vendorsRoute.GET, "/api/accounts/vendors", { query: { q: str(a.query) || undefined } })) as { vendors: Record<string, unknown>[] };
      const list = r.vendors.filter((v) => !v.archived);
      return { total: list.length, vendors: list.slice(0, limitOf(a.limit, 50, 200)).map((v) => ({ ...pick(v, ["id", "name", "gstin", "phone", "email", "state", "tdsSection"]), payable_rupees: rupees(Number(v.payable) || 0), bills: v.billCount, url: `${ctx.origin}/accounts/vendors/${v.id}` })) };
    },
  },
  {
    name: "list_accounts", title: "Chart of accounts", app: "accounts", readOnly: true,
    description: "The chart of accounts with each balance today (rupees): bank and cash, income, expense heads, assets, liabilities. Use it to pick the account for an expense.",
    input: S.obj({ type: S.str("Only this type: asset, liability, equity, income or expense", { enum: ["asset", "liability", "equity", "income", "expense"] }), query: S.str("Text to match in the name or code") }),
    run: async (ctx, a) => {
      const q = str(a.query).toLowerCase(), t = str(a.type);
      return (await chart(ctx)).filter((x) => (!t || x.type === t) && (!q || x.name.toLowerCase().includes(q) || x.code.toLowerCase().includes(q)))
        .map((x) => ({ id: x.id, code: x.code, name: x.name, type: x.type, sub: x.sub, balance_rupees: rupees(x.balance) }));
    },
  },
  {
    name: "account_statement", title: "Account statement", app: "accounts", readOnly: true,
    description: "Every entry in one account (a bank account, an expense head, a customer or vendor ledger) between two dates, with running balance. Defaults to this financial year. Rupees.",
    input: S.obj({ account: S.str("Account id, code or name"), from: S.date("From"), to: S.date("To") }, ["account"]),
    run: async (ctx, a) => {
      for (const k of ["from", "to"]) if (str(a[k]) && !isDate(str(a[k]))) throw new ToolError(`${k} must be YYYY-MM-DD`);
      const acc = accountOf(await chart(ctx), str(a.account));
      const r = must(await ctx.call(ledgerRoute.GET, "/api/accounts/ledger", { query: { accountId: acc.id, from: str(a.from) || undefined, to: str(a.to) || undefined } })) as Record<string, unknown>;
      return { amounts: "rupees", ...toRupees(r), account: acc.name, url: `${ctx.origin}/accounts/ledger/${acc.id}` };
    },
  },
  {
    name: "record_expense", title: "Record an expense", app: "accounts", readOnly: false,
    description: "Book an expense that's already been paid (cash, bank, UPI, card): what it was for, how much (rupees, before GST) and what it was paid from. Vendor bills to pay later are entered in the app.",
    input: S.obj({
      description: S.str("What was bought or paid for"),
      amount_rupees: S.num("Amount before GST, in rupees"),
      account: S.str("The expense head (account name, code or id), e.g. Office expenses, Travel, Rent"),
      paid_from: S.str("The bank, cash or card account it was paid from (name, code or id)"),
      date: S.date("When it was paid (default today)"), vendor: S.str("Who was paid (vendor name)"), gst_rate: S.num("GST % if a GST bill was given (e.g. 18)"),
      vendor_gstin: S.str("Vendor's GSTIN, to claim input credit"), bill_no: S.str("Their bill or receipt number"), notes: S.str("Notes"),
    }, ["amount_rupees", "account", "paid_from"]),
    run: async (ctx, a) => {
      const amount = Math.round(Number(a.amount_rupees) * 100);
      if (!(amount > 0)) throw new ToolError("amount_rupees must be more than 0");
      if (str(a.date) && !isDate(str(a.date))) throw new ToolError("date must be YYYY-MM-DD");
      const accounts = await chart(ctx);
      const head = accountOf(accounts, str(a.account)), from = accountOf(accounts, str(a.paid_from));
      if (!["bank", "cash", "credit_card"].includes(from.sub) && !["liability", "equity"].includes(from.type)) throw new ToolError(`${from.name} isn't a bank, cash or card account. Pick what it was paid from.`);
      const body = { kind: "expense", vendorName: str(a.vendor) || undefined, vendorGstin: str(a.vendor_gstin) || undefined, billNo: str(a.bill_no) || undefined,
        date: str(a.date) || new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10), paidFromAccountId: from.id, notes: str(a.notes) || undefined,
        items: [{ description: str(a.description) || head.name, accountId: head.id, amount, gstRate: num(a.gst_rate) ?? 0 }] };
      const b = must(await ctx.call(billsRoute.POST, "/api/accounts/bills", { method: "POST", body })) as Bill;
      return { recorded: true, ...billOut(ctx, b), account: head.name, paid_from: from.name };
    },
  },
];
