"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Banknote, HandCoins, Plus, Search, Users } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { CsvButton, Page, PageHead, api, btnPrimary, card, csvMoney, downloadCsv, field, fmtDate, inr, presets } from "./shared";
import { SelectField } from "@/components/ui/select-field";

/** A Zoho-style list: search, period, table on desktop, cards on phones, CSV. */
function useList<T>(type: string, period: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const range = presets().find((p) => p.id === period);
  useEffect(() => {
    const u = new URLSearchParams({ type });
    if (range) { u.set("from", range.from); u.set("to", range.to); }
    api<{ rows: T[] }>(`/api/accounts/lists?${u}`).then((r) => setRows(r.ok ? r.data.rows : []));
  }, [type, range?.from, range?.to]); // eslint-disable-line react-hooks/exhaustive-deps
  return rows;
}
const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
const th = "px-3 py-2.5 font-medium";
function Filters({ q, setQ, period, setPeriod, placeholder, onCsv }: { q: string; setQ: (v: string) => void; period?: string; setPeriod?: (v: string) => void; placeholder: string; onCsv: () => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <label className="relative flex-1 min-w-[200px]"><span className="sr-only">Search</span><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input className={field + " !py-2 pl-9"} placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {setPeriod && <SelectField aria-label="Period" className={sel} value={period} onChange={(e) => setPeriod(e.target.value)}><option value="all">Any date</option>{presets().map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</SelectField>}
      <CsvButton onClick={onCsv} />
    </div>
  );
}
/** Phones: the table becomes simple rows (who, what, amount) */
function PhoneRows<T>({ rows, keyOf, href, title, sub, amount, amountClass }: { rows: T[]; keyOf: (r: T) => string; href: (r: T) => string; title: (r: T) => string; sub: (r: T) => string; amount: (r: T) => string; amountClass?: (r: T) => string }) {
  return (
    <ul className="md:hidden phone-card divide-y divide-border/60 overflow-hidden">
      {rows.map((r) => (
        <li key={keyOf(r)}><Link href={href(r)} className="flex items-center gap-3 px-3.5 py-3 active:bg-muted">
          <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{title(r)}</span><span className="block truncate text-[13px] text-muted-foreground">{sub(r)}</span></span>
          <span className={`shrink-0 text-[15px] font-semibold tabular-nums ${amountClass?.(r) ?? ""}`}>{amount(r)}</span>
        </Link></li>
      ))}
    </ul>
  );
}
const match = (q: string, ...xs: (string | null | undefined)[]) => !q.trim() || xs.some((x) => (x ?? "").toLowerCase().includes(q.trim().toLowerCase()));

type Made = { id: string; date: string; amount: number; tds: number; reference: string | null; billId: string; kind: string; number: string; billNo: string | null; vendorName: string; paidThrough: string | null };
export function PaymentsMade() {
  const [period, setPeriod] = useState("all");
  const [q, setQ] = useState("");
  const rows = useList<Made>("payments-made", period);
  const shown = useMemo(() => (rows ?? []).filter((r) => match(q, r.vendorName, r.number, r.billNo, r.reference)), [rows, q]);
  const csv = () => downloadCsv("payments-made.csv", [["Date", "Reference#", "Vendor Name", "Bill#", "Paid Through", "Amount", "TDS"], ...shown.map((r) => [r.date, r.reference, r.vendorName, r.billNo || r.number, r.paidThrough, csvMoney(r.amount), csvMoney(r.tds)])]);
  return (
    <Page wide>
      <PageHead title="Payments made" sub="Money paid to vendors against bills and expenses, with any TDS held back.">
        <Link href="/accounts/bills?status=unpaid" data-phone-action="Pay a bill" className={btnPrimary}><Plus className="w-4 h-4" /> Pay a bill</Link>
      </PageHead>
      <Filters q={q} setQ={setQ} period={period} setPeriod={setPeriod} placeholder="Search vendor, bill# or reference" onCsv={csv} />
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : !shown.length ? <div className={card}><EmptyState icon={Banknote} title="No payments yet" text="Payments appear here when you pay a bill or save an expense." /></div> : (
        <>
          <p className="text-sm text-muted-foreground">{shown.length} payment{shown.length === 1 ? "" : "s"} · {inr(shown.reduce((s, r) => s + r.amount, 0))} paid{shown.some((r) => r.tds) ? ` · ${inr(shown.reduce((s, r) => s + r.tds, 0))} TDS` : ""}</p>
          <PhoneRows rows={shown} keyOf={(r) => r.id} href={(r) => `/accounts/expenses/${r.billId}`} title={(r) => r.vendorName} sub={(r) => `${fmtDate(r.date)} · ${r.billNo || r.number}${r.paidThrough ? ` · ${r.paidThrough}` : ""}`} amount={(r) => inr(r.amount)} />
          <div className={`${card} overflow-x-auto max-md:hidden`}>
            <table className="w-full text-sm min-w-[720px]">
              <thead className="bg-muted/40 text-xs text-muted-foreground uppercase tracking-wide"><tr className="text-left">
                <th className={`${th} pl-4`}>Date</th><th className={th}>Reference#</th><th className={th}>Vendor name</th><th className={th}>Bill#</th><th className={th}>Paid through</th><th className={`${th} text-right`}>TDS</th><th className={`${th} text-right pr-4`}>Amount</th></tr></thead>
              <tbody className="divide-y">{shown.map((r) => (
                <tr key={r.id} className="hover:bg-muted/30">
                  <td className="px-3 pl-4 py-2.5 whitespace-nowrap">{fmtDate(r.date)}</td><td className="px-3 py-2.5 text-muted-foreground">{r.reference || "–"}</td>
                  <td className="px-3 py-2.5 font-medium">{r.vendorName}</td>
                  <td className="px-3 py-2.5"><Link href={`/accounts/expenses/${r.billId}`} className="text-indigo-600 hover:underline">{r.billNo || r.number}</Link></td>
                  <td className="px-3 py-2.5 text-muted-foreground">{r.paidThrough}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.tds ? inr(r.tds) : "–"}</td><td className="px-3 pr-4 py-2.5 text-right tabular-nums font-medium">{inr(r.amount)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </>
      )}
    </Page>
  );
}

type Recv = { id: string; date: string; amount: number; tds: number; method: string | null; reference: string | null; invoiceId: string; number: string; customerName: string; depositTo: string | null };
export function PaymentsReceived() {
  const [period, setPeriod] = useState("all");
  const [q, setQ] = useState("");
  const rows = useList<Recv>("payments-received", period);
  const shown = useMemo(() => (rows ?? []).filter((r) => match(q, r.customerName, r.number, r.reference, r.method)), [rows, q]);
  const csv = () => downloadCsv("payments-received.csv", [["Date", "Reference#", "Customer Name", "Invoice#", "Mode", "Deposit To", "Amount", "TDS"], ...shown.map((r) => [r.date, r.reference, r.customerName, r.number, r.method, r.depositTo, csvMoney(r.amount), csvMoney(r.tds)])]);
  return (
    <Page wide>
      <PageHead title="Payments received" sub="Every payment recorded on an invoice, and the account it went into.">
        <Link href="/invoicing/invoices?status=unpaid" data-phone-action="Record payment" className={btnPrimary}><Plus className="w-4 h-4" /> Record a payment</Link>
      </PageHead>
      <Filters q={q} setQ={setQ} period={period} setPeriod={setPeriod} placeholder="Search customer, invoice# or reference" onCsv={csv} />
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : !shown.length ? <div className={card}><EmptyState icon={HandCoins} title="No payments yet" text="Record payments on invoices in Invoicing; they show here and in the books." /></div> : (
        <>
          <p className="text-sm text-muted-foreground">{shown.length} payment{shown.length === 1 ? "" : "s"} · {inr(shown.reduce((s, r) => s + r.amount, 0))} received</p>
          <PhoneRows rows={shown} keyOf={(r) => r.id} href={(r) => `/invoicing/invoices/${r.invoiceId}`} title={(r) => r.customerName} sub={(r) => `${fmtDate(r.date)} · ${r.number}${r.method ? ` · ${r.method}` : ""}`} amount={(r) => inr(r.amount)} amountClass={() => "text-emerald-600 dark:text-emerald-400"} />
          <div className={`${card} overflow-x-auto max-md:hidden`}>
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-muted/40 text-xs text-muted-foreground uppercase tracking-wide"><tr className="text-left">
                <th className={`${th} pl-4`}>Date</th><th className={th}>Reference#</th><th className={th}>Customer name</th><th className={th}>Invoice#</th><th className={th}>Mode</th><th className={th}>Deposit to</th><th className={`${th} text-right pr-4`}>Amount</th></tr></thead>
              <tbody className="divide-y">{shown.map((r) => (
                <tr key={r.id} className="hover:bg-muted/30">
                  <td className="px-3 pl-4 py-2.5 whitespace-nowrap">{fmtDate(r.date)}</td><td className="px-3 py-2.5 text-muted-foreground">{r.reference || "–"}</td>
                  <td className="px-3 py-2.5 font-medium">{r.customerName}</td>
                  <td className="px-3 py-2.5"><Link href={`/invoicing/invoices/${r.invoiceId}`} className="text-indigo-600 hover:underline">{r.number}</Link></td>
                  <td className="px-3 py-2.5 text-muted-foreground">{r.method || "–"}</td><td className="px-3 py-2.5 text-muted-foreground">{r.depositTo || "–"}</td>
                  <td className="px-3 pr-4 py-2.5 text-right tabular-nums font-medium">{inr(r.amount)}{r.tds ? <span className="block text-xs text-muted-foreground">+ {inr(r.tds)} TDS</span> : null}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </>
      )}
    </Page>
  );
}

type Cust = { name: string; gstin: string | null; email: string | null; phone: string | null; companyId: string | null; contactId: string | null; invoices: number; billed: number; received: number; receivable: number; overdue: number; lastInvoice: string };
export function CustomersList() {
  const [q, setQ] = useState("");
  const rows = useList<Cust>("customers", "all");
  const shown = useMemo(() => (rows ?? []).filter((r) => match(q, r.name, r.gstin, r.email, r.phone)), [rows, q]);
  const csv = () => downloadCsv("customers.csv", [["Name", "GSTIN", "Email", "Phone", "Invoices", "Billed", "Received", "Receivables", "Overdue"], ...shown.map((r) => [r.name, r.gstin, r.email, r.phone, r.invoices, csvMoney(r.billed), csvMoney(r.received), csvMoney(r.receivable), csvMoney(r.overdue)])]);
  return (
    <Page wide>
      <PageHead title="Customers" sub="Everyone you've invoiced, with what they owe. Their details live in Contacts.">
        <Link href="/contacts/new" data-phone-action="New customer" className={btnPrimary}><Plus className="w-4 h-4" /> New customer</Link>
      </PageHead>
      <Filters q={q} setQ={setQ} placeholder="Search name, GSTIN, email or phone" onCsv={csv} />
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : !shown.length ? <div className={card}><EmptyState icon={Users} title="No customers yet" text="Customers appear here once you issue an invoice to them." /></div> : (
        <>
          <p className="text-sm text-muted-foreground">{shown.length} customer{shown.length === 1 ? "" : "s"} · <span className="text-foreground font-medium">{inr(shown.reduce((s, r) => s + r.receivable, 0))}</span> receivable</p>
          <PhoneRows rows={shown} keyOf={(r) => r.name} href={(r) => `/invoicing/invoices?q=${encodeURIComponent(r.name)}`} title={(r) => r.name} sub={(r) => r.overdue ? `${inr(r.overdue)} overdue · ${r.invoices} invoices` : `${r.invoices} invoice${r.invoices === 1 ? "" : "s"}${r.phone ? ` · ${r.phone}` : ""}`} amount={(r) => (r.receivable ? inr(r.receivable) : "–")} amountClass={(r) => (r.overdue ? "text-red-600 dark:text-red-400" : "")} />
          <div className={`${card} overflow-x-auto max-md:hidden`}>
            <table className="w-full text-sm min-w-[720px]">
              <thead className="bg-muted/40 text-xs text-muted-foreground uppercase tracking-wide"><tr className="text-left">
                <th className={`${th} pl-4`}>Name</th><th className={th}>GSTIN</th><th className={th}>Email / phone</th><th className={`${th} text-right`}>Invoices</th><th className={`${th} text-right`}>Receivables</th><th className={`${th} text-right pr-4`}>Overdue</th></tr></thead>
              <tbody className="divide-y">{shown.map((r) => (
                <tr key={r.name} className="hover:bg-muted/30">
                  <td className="px-3 pl-4 py-2.5"><Link href={`/invoicing/invoices?q=${encodeURIComponent(r.name)}`} className="font-medium text-indigo-600 hover:underline">{r.name}</Link></td>
                  <td className="px-3 py-2.5 text-muted-foreground">{r.gstin || "Unregistered"}</td>
                  <td className="px-3 py-2.5 text-muted-foreground truncate max-w-[220px]">{[r.email, r.phone].filter(Boolean).join(" · ") || "–"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.invoices}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-medium">{inr(r.receivable)}</td>
                  <td className={`px-3 pr-4 py-2.5 text-right tabular-nums ${r.overdue ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`}>{r.overdue ? inr(r.overdue) : "–"}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </>
      )}
    </Page>
  );
}
