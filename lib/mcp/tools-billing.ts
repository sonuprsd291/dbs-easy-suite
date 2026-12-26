/** MCP tools: Billing beyond single quotes and invoices (those are in tools.ts). */
import * as dashboardRoute from "@/app/api/invoices/dashboard/route";
import * as itemsRoute from "@/app/api/invoices/items/route";
import * as reportsRoute from "@/app/api/invoices/reports/route";
import * as recurringRoute from "@/app/api/invoices/recurring/route";
import * as convertRoute from "@/app/api/invoices/[id]/convert/route";
import { S, money, must, pick, rupees, str, top, type Row, type Tool } from "./kit";

export const BILLING_TOOLS: Tool[] = [
  {
    name: "billing_summary", title: "Billing summary", app: "invoice", readOnly: true,
    description: "Where billing stands: outstanding and overdue amounts, ageing, billed and collected this month, open quotes, and the most overdue invoices.",
    input: S.obj({}),
    run: async (ctx) => {
      const { needsAttention, recent, ...d } = must(await ctx.call(dashboardRoute.GET, "/api/invoices/dashboard")) as Row & { needsAttention: Row[]; recent: Row[] };
      const row = (r: Row) => ({ ...pick(r, ["id", "type", "number", "issueDate", "dueDate"]), customer: r.customerName, status: r.displayStatus ?? r.status,
        total_rupees: rupees(Number(r.total)), due_rupees: rupees(Number(r.total) - Number(r.paid)), url: `${ctx.origin}/invoicing/invoices/${r.id}` });
      return { ...(money(d, ["outstanding", "overdue", "billedMonth", "taxMonth", "collectedMonth", "aging", "quotesOpenValue"]) as Row), mostOverdue: needsAttention.map(row), recent: recent.map(row) };
    },
  },
  {
    name: "list_saved_items", title: "Saved products and services", app: "invoice", readOnly: true,
    description: "The price list used on quotes and invoices: name, HSN, unit, price before GST and GST rate. Check it before drafting a quote or invoice.",
    input: S.obj({ query: S.str("Text to match"), limit: S.limit(50, 200) }),
    run: async (ctx, a) => {
      const r = must(await ctx.call(itemsRoute.GET, "/api/invoices/items", { query: { q: str(a.query) } })) as { items: Row[] };
      const t = top(r.items, a.limit, 50, 200);
      return { total: t.total, items: t.rows.map((i) => ({ ...pick(i, ["id", "name", "description", "hsn", "unit"]), rate_rupees: rupees(Number(i.rate)), gst_rate: i.gstRate })) };
    },
  },
  {
    name: "gst_sales_report", title: "GST sales report", app: "invoice", readOnly: true,
    description: "GSTR-1 style summary of issued invoices for a period: totals, B2C by state and rate, HSN summary, documents issued. Ask for one section to see its rows. For accountants and admins.",
    input: S.obj({ from: S.str("Start date YYYY-MM-DD"), to: S.str("End date YYYY-MM-DD"), section: S.str("Also list these rows", { enum: ["register", "b2b", "b2cl", "advances"] }) }, ["from", "to"]),
    run: async (ctx, a) => {
      const r = must(await ctx.call(reportsRoute.GET, "/api/invoices/reports", { query: { from: str(a.from), to: str(a.to) } })) as Row;
      const TAX = ["taxable", "igst", "cgst", "sgst", "total", "paid"];
      // `cancelled` and `count` are numbers of invoices, not amounts
      const out = money(pick(r, ["from", "to", "registered", "totals", "b2cs", "nil", "hsn", "docs"]), TAX) as Row;
      if (["register", "b2b", "b2cl"].includes(str(a.section))) out[str(a.section)] = money(r[str(a.section)], TAX);
      // In `advances`, received and adjusted are tables, except on each receipt, where they're amounts
      if (a.section === "advances") { const { receipts, ...tables } = r.advances as Row; out.advances = { ...(money(tables, TAX) as Row), receipts: money(receipts, ["total", "received", "adjusted"]) }; }
      return out;
    },
  },
  {
    name: "list_recurring_invoices", title: "Recurring invoices", app: "invoice", readOnly: true,
    description: "Invoices that repeat on a schedule: customer, how often, next date, and whether they go out by themselves or wait as drafts. For accountants and admins.",
    input: S.obj({}),
    run: async (ctx) => {
      const r = must(await ctx.call(recurringRoute.GET, "/api/invoices/recurring")) as { recurring: (Row & { template?: Row })[] };
      return r.recurring.map((x) => ({ ...pick(x, ["id", "name", "active", "frequency", "startDate", "nextDate", "endDate", "count", "maxCount", "issueAs", "sendEmail", "sendWhatsApp", "lastRunAt", "lastResult"]), customer: x.template?.customerName, url: `${ctx.origin}/invoicing/recurring/${x.id}` }));
    },
  },
  {
    name: "convert_quote", title: "Turn a quote into an invoice", app: "invoice", readOnly: false,
    description: "Make a DRAFT invoice from a quote or proforma (nothing is sent). Doing it twice returns the same invoice.",
    input: S.obj({ quote_id: S.str("The quote's id") }, ["quote_id"]),
    run: async (ctx, a) => {
      const id = str(a.quote_id);
      const d = must(await ctx.call(convertRoute.POST, `/api/invoices/${id}/convert`, { method: "POST", params: { id } })) as Row;
      return { invoice_id: d.id, number: d.number, status: d.status, customer: d.customerName, total_rupees: rupees(Number(d.total)), url: `${ctx.origin}/invoicing/invoices/${d.id}` };
    },
  },
];
