"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Amt, CsvButton, Loading, Page, PageHead, PeriodPicker, api, card, csvMoney, downloadCsv, fmtDate, fyOf, inr, today } from "./shared";

type Row = { id: string; code: string; name: string; amount: number };
type PL = { from: string; to: string; sales: Row[]; cogs: Row[]; grossProfit: number; expenses: Row[]; operatingProfit: number; otherIncome: Row[]; otherExpenses: Row[]; netProfit: number; totalIncome: number; totalExpenses: number };
type BS = { asOf: string; assets: Row[]; liabilities: Row[]; equity: Row[]; retainedEarnings: number; currentProfit: number; totalAssets: number; totalLiabilities: number; totalEquity: number; balanced: boolean };
type TB = { asOf: string; rows: { id: string; code: string; name: string; type: string; debit: number; credit: number }[]; debit: number; credit: number };
type CF = { from: string; to: string; opening: number; closing: number; operating: { label: string; amount: number }[]; investing: { label: string; amount: number }[]; financing: { label: string; amount: number }[]; netOperating: number; netInvesting: number; netFinancing: number };
type Aging = { asOf: string; rows: { id: string; number: string; billNo: string | null; vendorName: string; date: string; dueDate: string | null; due: number; late: number; bucket: string }[]; buckets: Record<string, number>; total: number };
type Parties = { asOf: string; rows: { name: string; balance: number }[] };

/** Reports, named and grouped as in Zoho Books. */
const TABS = [
  { id: "pl", label: "Profit and Loss", group: "Business Overview", blurb: "Income, expenses and net profit for a period" },
  { id: "bs", label: "Balance Sheet", group: "Business Overview", blurb: "Assets, liabilities and equity on a date" },
  { id: "cf", label: "Cash Flow Statement", group: "Business Overview", blurb: "Money in and out of bank and cash" },
  { id: "ar", label: "AR Aging Summary", group: "Receivables", blurb: "Unpaid invoices by how late they are" },
  { id: "customers", label: "Customer Balances", group: "Receivables", blurb: "What each customer owes" },
  { id: "aging", label: "AP Aging Summary", group: "Payables", blurb: "Unpaid bills by how late they are" },
  { id: "vendors", label: "Vendor Balances", group: "Payables", blurb: "What you owe each vendor" },
  { id: "purchases", label: "Purchases by Vendor & Expenses by Category", group: "Purchases and Expenses", blurb: "Where the money went" },
  { id: "gl", label: "General Ledger", group: "Accountant", blurb: "Opening, debits, credits and closing for every account" },
  { id: "tb", label: "Trial Balance", group: "Accountant", blurb: "Every account's debit or credit balance" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const pointInTime = (t: Tab) => t === "bs" || t === "tb" || t === "customers" || t === "aging" || t === "ar" || t === "vendors";

export function ReportsPage() {
  const sp = useSearchParams();
  const tab = TABS.find((t) => t.id === sp.get("tab"))?.id as Tab | undefined;
  return tab ? <Report key={tab} tab={tab} /> : <ReportsCenter />;
}

function ReportsCenter() {
  const groups = [...new Set(TABS.map((t) => t.group))];
  return (
    <Page wide>
      <PageHead title="Reports" sub="Straight from the books. Each one downloads as CSV for your CA." />
      <div className="grid md:grid-cols-2 gap-5">
        {groups.map((g) => (
          <section key={g} className={`${card} overflow-hidden`}>
            <h2 className="px-4 pt-4 pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g}</h2>
            <ul className="divide-y">{TABS.filter((t) => t.group === g).map((t) => (
              <li key={t.id}><Link href={`/accounts/reports?tab=${t.id}`} className="block px-4 py-2.5 hover:bg-muted/40"><span className="block text-sm font-medium text-indigo-600">{t.label}</span><span className="block text-xs text-muted-foreground">{t.blurb}</span></Link></li>
            ))}</ul>
          </section>
        ))}
        <section className={`${card} overflow-hidden`}>
          <h2 className="px-4 pt-4 pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Taxes</h2>
          <ul className="divide-y">
            <li><Link href="/accounts/tax" className="block px-4 py-2.5 hover:bg-muted/40"><span className="block text-sm font-medium text-indigo-600">GSTR-3B Summary</span><span className="block text-xs text-muted-foreground">Tax on sales, input credit and set-off by month</span></Link></li>
            <li><Link href="/invoicing/reports" className="block px-4 py-2.5 hover:bg-muted/40"><span className="block text-sm font-medium text-indigo-600">GSTR-1 data</span><span className="block text-xs text-muted-foreground">B2B, B2C and HSN-wise sales from Invoicing</span></Link></li>
            <li><Link href="/accounts/tds" className="block px-4 py-2.5 hover:bg-muted/40"><span className="block text-sm font-medium text-indigo-600">TDS Summary</span><span className="block text-xs text-muted-foreground">Deducted by section and quarter, deposits, and TDS customers held back</span></Link></li>
          </ul>
        </section>
        <section className={`${card} overflow-hidden`}>
          <h2 className="px-4 pt-4 pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Activity</h2>
          <ul className="divide-y">
            <li><Link href="/accounts/journals?kind=" className="block px-4 py-2.5 hover:bg-muted/40"><span className="block text-sm font-medium text-indigo-600">Journal Report</span><span className="block text-xs text-muted-foreground">Every entry in the books</span></Link></li>
            <li><Link href="/accounts/chart" className="block px-4 py-2.5 hover:bg-muted/40"><span className="block text-sm font-medium text-indigo-600">Account Transactions</span><span className="block text-xs text-muted-foreground">Open any account for its ledger</span></Link></li>
          </ul>
        </section>
      </div>
    </Page>
  );
}

function Report({ tab }: { tab: Tab }) {
  const [fy] = useState(() => fyOf(today()));
  const [from, setFrom] = useState(fy[0]);
  const [to, setTo] = useState(fy[1]);
  const [asOf, setAsOf] = useState(today());
  const [got, setGot] = useState<{ key: string; data: unknown } | null>(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const t = TABS.find((x) => x.id === tab)!;
  // Data is kept with the query it answers, so a report never renders another one's figures
  const key = `${tab}|${from}|${to}|${asOf}`;
  useEffect(() => {
    api(`/api/accounts/reports?type=${tab}&from=${from}&to=${to}&asOf=${asOf}`).then((r) => {
      if (r.ok) { setGot({ key, data: r.data }); setErr(""); } else setErr((r.data as { error?: string }).error ?? "Couldn't load");
    });
  }, [key, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = got?.key === key ? got.data : null;

  return (
    <Page wide>
      <Link href="/accounts/reports" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">← Reports</Link>
      <PageHead title={t.label} sub={t.blurb} />
      {pointInTime(tab) ? <PeriodPicker from={asOf} to={asOf} single onChange={(_, x) => setAsOf(x)} /> : <PeriodPicker from={from} to={to} onChange={(f, x) => { setFrom(f); setTo(x); }} />}
      {!data ? <Loading error={err || null} retry={() => { setErr(""); setTick((n) => n + 1); }} h="h-96" /> : (
        tab === "pl" ? <ProfitLoss d={data as PL} /> : tab === "bs" ? <BalanceSheet d={data as BS} /> : tab === "tb" ? <TrialBal d={data as TB} />
          : tab === "cf" ? <CashFlow d={data as CF} /> : tab === "aging" ? <AgingView d={data as Aging} /> : tab === "ar" ? <ARView d={data as AR} />
          : tab === "purchases" ? <PurchasesView d={data as Purch} /> : tab === "gl" ? <GLView d={data as GL} />
          : <PartiesView d={data as Parties} who={tab === "vendors" ? "vendor" : "customer"} />
      )}
    </Page>
  );
}

type AR = { asOf: string; rows: { id: string; number: string; customerName: string; dueDate: string | null; due: number; late: number }[]; buckets: Record<string, number>; total: number };
function ARView({ d }: { d: AR }) {
  const B: [string, string][] = [["current", "Current"], ["1-15", "1-15 days"], ["16-30", "16-30 days"], ["31-45", "31-45 days"], ["45+", "Above 45 days"]];
  const by = new Map<string, Record<string, number>>();
  for (const r of d.rows) { const k = r.late <= 0 ? "current" : r.late <= 15 ? "1-15" : r.late <= 30 ? "16-30" : r.late <= 45 ? "31-45" : "45+"; const m = by.get(r.customerName) ?? {}; m[k] = (m[k] ?? 0) + r.due; by.set(r.customerName, m); }
  const csv = () => downloadCsv(`ar-aging-${d.asOf}.csv`, [["Customer Name", ...B.map((b) => b[1]), "Total"], ...[...by.entries()].map(([n, m]) => [n, ...B.map(([k]) => csvMoney(m[k] ?? 0)), csvMoney(Object.values(m).reduce((s, x) => s + x, 0))])]);
  return (
    <section className={`${card} overflow-x-auto`}>
      <div className="flex px-4 pt-4"><p className="text-sm mr-auto">Total <span className="font-semibold tabular-nums">{inr(d.total)}</span></p><CsvButton onClick={csv} /></div>
      {!d.rows.length ? <p className="px-4 py-4 text-sm text-muted-foreground">No unpaid invoices.</p> : (
        <table className="w-full text-sm min-w-[720px]">
          <thead className="text-xs text-muted-foreground uppercase"><tr className="text-left"><th className="px-4 py-2 font-medium">Customer name</th>{B.map(([k, l]) => <th key={k} className="px-3 py-2 font-medium text-right">{l}</th>)}<th className="px-4 py-2 font-medium text-right">Total</th></tr></thead>
          <tbody className="divide-y">{[...by.entries()].map(([n, m]) => <tr key={n}><td className="px-4 py-2">{n}</td>{B.map(([k]) => <td key={k} className={`px-3 py-2 text-right tabular-nums ${k !== "current" && m[k] ? "text-red-600 dark:text-red-400" : ""}`}>{m[k] ? inr(m[k]) : "–"}</td>)}<td className="px-4 py-2 text-right tabular-nums font-medium">{inr(Object.values(m).reduce((s, x) => s + x, 0))}</td></tr>)}
            <tr className="bg-muted/40 font-semibold"><td className="px-4 py-2">Total</td>{B.map(([k]) => <td key={k} className="px-3 py-2 text-right tabular-nums">{inr(d.buckets[k] ?? 0)}</td>)}<td className="px-4 py-2 text-right tabular-nums">{inr(d.total)}</td></tr></tbody>
        </table>
      )}
    </section>
  );
}

type Purch = { from: string; to: string; byVendor: { name: string; count: number; taxable: number; total: number }[]; byCategory: Row[] };
function PurchasesView({ d }: { d: Purch }) {
  const csv = () => downloadCsv(`purchases-${d.from}-${d.to}.csv`, [["Purchases by Vendor"], ["Vendor Name", "Bills", "Amount (excl. tax)", "Amount (incl. tax)"], ...d.byVendor.map((v) => [v.name, v.count, csvMoney(v.taxable), csvMoney(v.total)]), [], ["Expenses by Category"], ["Account", "Amount"], ...d.byCategory.map((c) => [c.name, csvMoney(c.amount)])]);
  return (
    <div className="space-y-3">
      <div className="flex"><span className="mr-auto" /><CsvButton onClick={csv} /></div>
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <section className={`${card} overflow-hidden`}><h2 className="px-4 pt-4 pb-2 font-semibold">Purchases by vendor</h2>
          {!d.byVendor.length ? <p className="px-4 pb-4 text-sm text-muted-foreground">None in this period.</p> : <table className="w-full text-sm"><tbody className="divide-y">{d.byVendor.map((v) => <tr key={v.name}><td className="px-4 py-2">{v.name}<span className="block text-xs text-muted-foreground">{v.count} bill{v.count === 1 ? "" : "s"}</span></td><td className="px-4 py-2 text-right tabular-nums">{inr(v.total)}</td></tr>)}</tbody></table>}</section>
        <section className={`${card} overflow-hidden`}><h2 className="px-4 pt-4 pb-2 font-semibold">Expenses by category</h2>
          {!d.byCategory.length ? <p className="px-4 pb-4 text-sm text-muted-foreground">None in this period.</p> : <table className="w-full text-sm"><tbody className="divide-y">{d.byCategory.map((c) => <tr key={c.id}><td className="px-4 py-2"><Link href={`/accounts/ledger/${c.id}`} className="hover:underline">{c.name}</Link></td><td className="px-4 py-2 text-right tabular-nums">{inr(c.amount)}</td></tr>)}</tbody></table>}</section>
      </div>
    </div>
  );
}

type GL = { from: string; to: string; rows: { id: string; code: string; name: string; type: string; opening: number; debit: number; credit: number; closing: number }[] };
function GLView({ d }: { d: GL }) {
  const dc = (v: number) => (v ? `${inr(Math.abs(v))} ${v > 0 ? "Dr" : "Cr"}` : "–");
  const csv = () => downloadCsv(`general-ledger-${d.from}-${d.to}.csv`, [["Account Code", "Account", "Opening", "Debit", "Credit", "Closing"], ...d.rows.map((r) => [r.code, r.name, csvMoney(r.opening), csvMoney(r.debit), csvMoney(r.credit), csvMoney(r.closing)])]);
  return (
    <section className={`${card} overflow-x-auto`}>
      <div className="flex px-4 pt-4"><span className="mr-auto text-sm text-muted-foreground">{fmtDate(d.from)} to {fmtDate(d.to)}</span><CsvButton onClick={csv} /></div>
      <table className="w-full text-sm min-w-[680px]">
        <thead className="text-xs text-muted-foreground uppercase"><tr className="text-left"><th className="px-4 py-2 font-medium">Account</th><th className="px-3 py-2 font-medium text-right">Opening</th><th className="px-3 py-2 font-medium text-right">Debit</th><th className="px-3 py-2 font-medium text-right">Credit</th><th className="px-4 py-2 font-medium text-right">Closing</th></tr></thead>
        <tbody className="divide-y">{d.rows.map((r) => <tr key={r.id} className="hover:bg-muted/30"><td className="px-4 py-2"><span className="text-xs text-muted-foreground mr-2 tabular-nums">{r.code}</span><Link href={`/accounts/ledger/${r.id}`} className="hover:underline">{r.name}</Link></td>
          <td className="px-3 py-2 text-right tabular-nums">{dc(r.opening)}</td><td className="px-3 py-2 text-right tabular-nums">{r.debit ? inr(r.debit) : "–"}</td><td className="px-3 py-2 text-right tabular-nums">{r.credit ? inr(r.credit) : "–"}</td><td className="px-4 py-2 text-right tabular-nums font-medium">{dc(r.closing)}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

function Section({ title, rows, total, totalLabel }: { title: string; rows: Row[]; total?: number; totalLabel?: string }) {
  if (!rows.length && total === undefined) return null;
  return (
    <>
      <tr><td colSpan={2} className="px-4 pt-4 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</td></tr>
      {rows.map((r) => <tr key={r.id} className="hover:bg-muted/30"><td className="px-4 py-1.5 pl-6"><Link href={`/accounts/ledger/${r.id}`} className="hover:underline">{r.name}</Link></td><td className="px-4 py-1.5 text-right"><Amt v={r.amount} /></td></tr>)}
      {total !== undefined && <tr className="font-medium"><td className="px-4 py-1.5 pl-6">{totalLabel ?? `Total ${title.toLowerCase()}`}</td><td className="px-4 py-1.5 text-right border-t"><Amt v={total} dash={false} /></td></tr>}
    </>
  );
}
const Big = ({ label, v }: { label: string; v: number }) => <tr className="bg-muted/40 font-semibold"><td className="px-4 py-2.5">{label}</td><td className="px-4 py-2.5 text-right"><Amt v={v} dash={false} /></td></tr>;
const sum = (r: Row[]) => r.reduce((s, x) => s + x.amount, 0);

function ProfitLoss({ d }: { d: PL }) {
  function csv() {
    const rows: (string | number)[][] = [["Profit & loss", `${d.from} to ${d.to}`], []];
    const add = (t: string, xs: Row[]) => { rows.push([t]); xs.forEach((r) => rows.push([r.name, csvMoney(r.amount)])); };
    add("Sales", d.sales); add("Cost of sales", d.cogs); rows.push(["Gross profit", csvMoney(d.grossProfit)]);
    add("Operating expenses", d.expenses); rows.push(["Operating profit", csvMoney(d.operatingProfit)]);
    add("Other income", d.otherIncome); add("Other expenses", d.otherExpenses); rows.push(["Net profit", csvMoney(d.netProfit)]);
    downloadCsv(`profit-and-loss-${d.from}-${d.to}.csv`, rows);
  }
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="flex items-center gap-3 px-4 pt-4"><p className="text-sm text-muted-foreground mr-auto">{fmtDate(d.from)} to {fmtDate(d.to)}</p><CsvButton onClick={csv} /></div>
      <table className="w-full text-sm">
        <tbody>
          <Section title="Sales" rows={d.sales} total={sum(d.sales)} />
          {d.cogs.length > 0 && <Section title="Cost of sales" rows={d.cogs} total={sum(d.cogs)} />}
          <Big label="Gross profit" v={d.grossProfit} />
          <Section title="Operating expenses" rows={d.expenses} total={sum(d.expenses)} />
          <Big label="Operating profit" v={d.operatingProfit} />
          {d.otherIncome.length > 0 && <Section title="Other income" rows={d.otherIncome} total={sum(d.otherIncome)} />}
          {d.otherExpenses.length > 0 && <Section title="Other expenses" rows={d.otherExpenses} total={sum(d.otherExpenses)} />}
          <tr className="bg-indigo-50 dark:bg-indigo-950/40 font-bold text-base"><td className="px-4 py-3">Net {d.netProfit >= 0 ? "profit" : "loss"}</td><td className="px-4 py-3 text-right"><Amt v={d.netProfit} dash={false} /></td></tr>
        </tbody>
      </table>
    </section>
  );
}

function BalanceSheet({ d }: { d: BS }) {
  function csv() {
    const rows: (string | number)[][] = [["Balance sheet as on", d.asOf], [], ["Assets"], ...d.assets.map((r) => [r.name, csvMoney(r.amount)]), ["Total assets", csvMoney(d.totalAssets)], [],
      ["Liabilities"], ...d.liabilities.map((r) => [r.name, csvMoney(r.amount)]), ["Total liabilities", csvMoney(d.totalLiabilities)], [],
      ["Equity"], ...d.equity.map((r) => [r.name, csvMoney(r.amount)]), ["Retained earnings", csvMoney(d.retainedEarnings)], ["Profit this year", csvMoney(d.currentProfit)], ["Total equity", csvMoney(d.totalEquity)]];
    downloadCsv(`balance-sheet-${d.asOf}.csv`, rows);
  }
  return (
    <div className="space-y-3">
      <p className={`flex items-center gap-1.5 text-sm ${d.balanced ? "text-green-700 dark:text-green-400" : "text-red-600"}`}>
        {d.balanced ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}{d.balanced ? "Balanced: assets equal liabilities plus equity." : `Out by ${inr(d.totalAssets - d.totalLiabilities - d.totalEquity)}`}
        <span className="ml-auto"><CsvButton onClick={csv} /></span></p>
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <section className={`${card} overflow-hidden`}><table className="w-full text-sm"><tbody>
          <Section title="Assets" rows={d.assets} /><Big label="Total assets" v={d.totalAssets} /></tbody></table></section>
        <section className={`${card} overflow-hidden`}><table className="w-full text-sm"><tbody>
          <Section title="Liabilities" rows={d.liabilities} total={d.totalLiabilities} />
          <Section title="Equity" rows={[...d.equity, { id: "re", code: "", name: "Retained earnings (earlier years)", amount: d.retainedEarnings }, { id: "cp", code: "", name: "Profit this year", amount: d.currentProfit }].filter((r) => r.amount)} total={d.totalEquity} />
          <Big label="Liabilities + equity" v={d.totalLiabilities + d.totalEquity} /></tbody></table></section>
      </div>
    </div>
  );
}

function TrialBal({ d }: { d: TB }) {
  const csv = () => downloadCsv(`trial-balance-${d.asOf}.csv`, [["Code", "Account", "Debit", "Credit"], ...d.rows.map((r) => [r.code, r.name, r.debit ? csvMoney(r.debit) : "", r.credit ? csvMoney(r.credit) : ""]), ["", "Total", csvMoney(d.debit), csvMoney(d.credit)]]);
  return (
    <section className={`${card} overflow-x-auto`}>
      <div className="flex px-4 pt-4"><p className={`text-sm mr-auto ${d.debit === d.credit ? "text-green-700 dark:text-green-400" : "text-red-600"}`}>{d.debit === d.credit ? "Debits equal credits." : "Debits and credits don't match."}</p><CsvButton onClick={csv} /></div>
      <table className="w-full text-sm min-w-[520px]">
        <thead className="text-xs text-muted-foreground"><tr className="text-left"><th className="px-4 py-2 font-medium">Account</th><th className="px-4 py-2 font-medium text-right">Debit</th><th className="px-4 py-2 font-medium text-right">Credit</th></tr></thead>
        <tbody className="divide-y">
          {d.rows.map((r) => <tr key={r.id} className="hover:bg-muted/30"><td className="px-4 py-1.5"><span className="text-xs text-muted-foreground mr-2 tabular-nums">{r.code}</span><Link href={`/accounts/ledger/${r.id}`} className="hover:underline">{r.name}</Link></td>
            <td className="px-4 py-1.5 text-right tabular-nums">{r.debit ? inr(r.debit) : ""}</td><td className="px-4 py-1.5 text-right tabular-nums">{r.credit ? inr(r.credit) : ""}</td></tr>)}
          <tr className="font-semibold bg-muted/40"><td className="px-4 py-2.5">Total</td><td className="px-4 py-2.5 text-right tabular-nums">{inr(d.debit)}</td><td className="px-4 py-2.5 text-right tabular-nums">{inr(d.credit)}</td></tr>
        </tbody>
      </table>
    </section>
  );
}

function CashFlow({ d }: { d: CF }) {
  const block = (title: string, rows: { label: string; amount: number }[], net: number) => (
    <>
      <tr><td colSpan={2} className="px-4 pt-4 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</td></tr>
      {rows.length ? rows.map((r) => <tr key={r.label}><td className="px-4 py-1.5 pl-6">{r.label}</td><td className="px-4 py-1.5 text-right"><Amt v={r.amount} /></td></tr>)
        : <tr><td className="px-4 py-1.5 pl-6 text-muted-foreground">None</td><td /></tr>}
      <tr className="font-medium"><td className="px-4 py-1.5 pl-6">Net {title.toLowerCase()}</td><td className="px-4 py-1.5 text-right border-t"><Amt v={net} dash={false} /></td></tr>
    </>
  );
  const csv = () => downloadCsv(`cash-flow-${d.from}-${d.to}.csv`, [["Cash flow", `${d.from} to ${d.to}`], ["Opening cash & bank", csvMoney(d.opening)],
    ["Operating"], ...d.operating.map((r) => [r.label, csvMoney(r.amount)]), ["Investing"], ...d.investing.map((r) => [r.label, csvMoney(r.amount)]),
    ["Financing"], ...d.financing.map((r) => [r.label, csvMoney(r.amount)]), ["Closing cash & bank", csvMoney(d.closing)]]);
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="flex px-4 pt-4"><p className="text-sm text-muted-foreground mr-auto">Money in and out of bank and cash, by what it was for.</p><CsvButton onClick={csv} /></div>
      <table className="w-full text-sm"><tbody>
        <Big label="Cash & bank at the start" v={d.opening} />
        {block("Operating activities", d.operating, d.netOperating)}
        {block("Investing activities", d.investing, d.netInvesting)}
        {block("Financing activities", d.financing, d.netFinancing)}
        <Big label="Cash & bank at the end" v={d.closing} />
      </tbody></table>
    </section>
  );
}

function AgingView({ d }: { d: Aging }) {
  const csv = () => downloadCsv(`bills-to-pay-${d.asOf}.csv`, [["Vendor", "Bill", "Their no.", "Date", "Due", "Days late", "Amount due"], ...d.rows.map((r) => [r.vendorName, r.number, r.billNo, r.date, r.dueDate, Math.max(0, r.late), csvMoney(r.due)])]);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {([["current", "Not due yet"], ["1-30", "1–30 days late"], ["31-60", "31–60 days late"], ["60+", "Over 60 days"]] as const).map(([k, l]) => (
          <div key={k} className={`${card} p-3`}><p className="text-xs text-muted-foreground">{l}</p><p className={`text-lg font-bold tabular-nums ${k !== "current" && d.buckets[k] ? "text-red-600 dark:text-red-400" : ""}`}>{inr(d.buckets[k] ?? 0)}</p></div>
        ))}
      </div>
      <section className={`${card} overflow-x-auto`}>
        <div className="flex px-4 pt-4"><p className="text-sm mr-auto">Total <span className="font-semibold tabular-nums">{inr(d.total)}</span></p><CsvButton onClick={csv} /></div>
        {!d.rows.length ? <p className="px-4 py-4 text-sm text-muted-foreground">No unpaid bills.</p> : (
          <table className="w-full text-sm min-w-[560px]"><tbody className="divide-y">
            {d.rows.map((r) => <tr key={r.id} className="hover:bg-muted/30"><td className="px-4 py-2"><Link href={`/accounts/expenses/${r.id}`} className="font-medium hover:underline">{r.vendorName}</Link><span className="block text-xs text-muted-foreground">{r.billNo || r.number}</span></td>
              <td className="px-3 py-2 text-muted-foreground">{r.dueDate ? `Due ${fmtDate(r.dueDate)}` : "No due date"}</td>
              <td className={`px-3 py-2 ${r.late > 0 ? "text-red-600" : "text-muted-foreground"}`}>{r.late > 0 ? `${r.late} days late` : "On time"}</td>
              <td className="px-4 py-2 text-right tabular-nums font-medium">{inr(r.due)}</td></tr>)}
          </tbody></table>
        )}
      </section>
    </div>
  );
}

function PartiesView({ d, who }: { d: Parties; who: "customer" | "vendor" }) {
  const total = d.rows.reduce((s, r) => s + r.balance, 0);
  const csv = () => downloadCsv(`${who}-balances-${d.asOf}.csv`, [[who === "customer" ? "Customer Name" : "Vendor Name", "Balance"], ...d.rows.map((r) => [r.name, csvMoney(r.balance)])]);
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="flex px-4 pt-4"><p className="text-sm mr-auto">Total <span className="font-semibold tabular-nums">{inr(total)}</span> on {fmtDate(d.asOf)}</p><CsvButton onClick={csv} /></div>
      {!d.rows.length ? <p className="px-4 py-4 text-sm text-muted-foreground">{who === "customer" ? "Nobody owes you anything." : "You don't owe any vendor."}</p> : (
        <table className="w-full text-sm"><tbody className="divide-y">
          {d.rows.sort((a, b) => b.balance - a.balance).map((r) => <tr key={r.name}><td className="px-4 py-2">{r.name}</td><td className="px-4 py-2 text-right"><Amt v={r.balance} /></td></tr>)}
        </tbody></table>
      )}
      {who === "customer" && <p className="px-4 py-3 text-xs text-muted-foreground border-t">Chase payments from <Link href="/invoicing/invoices?status=unpaid" className="text-indigo-600 hover:underline">Invoicing</Link>.</p>}
    </section>
  );
}
