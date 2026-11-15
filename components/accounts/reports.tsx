"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Amt, CsvButton, Page, PageHead, PeriodPicker, api, card, csvMoney, downloadCsv, fmtDate, fyOf, inr, today } from "./shared";

type Row = { id: string; code: string; name: string; amount: number };
type PL = { from: string; to: string; sales: Row[]; cogs: Row[]; grossProfit: number; expenses: Row[]; operatingProfit: number; otherIncome: Row[]; otherExpenses: Row[]; netProfit: number; totalIncome: number; totalExpenses: number };
type BS = { asOf: string; assets: Row[]; liabilities: Row[]; equity: Row[]; retainedEarnings: number; currentProfit: number; totalAssets: number; totalLiabilities: number; totalEquity: number; balanced: boolean };
type TB = { asOf: string; rows: { id: string; code: string; name: string; type: string; debit: number; credit: number }[]; debit: number; credit: number };
type CF = { from: string; to: string; opening: number; closing: number; operating: { label: string; amount: number }[]; investing: { label: string; amount: number }[]; financing: { label: string; amount: number }[]; netOperating: number; netInvesting: number; netFinancing: number };
type Aging = { asOf: string; rows: { id: string; number: string; billNo: string | null; vendorName: string; date: string; dueDate: string | null; due: number; late: number; bucket: string }[]; buckets: Record<string, number>; total: number };
type Parties = { asOf: string; rows: { name: string; balance: number }[] };

const TABS = [
  { id: "pl", label: "Profit & loss" }, { id: "bs", label: "Balance sheet" }, { id: "cf", label: "Cash flow" }, { id: "tb", label: "Trial balance" },
  { id: "customers", label: "Customers owe" }, { id: "aging", label: "Bills to pay" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const pointInTime = (t: Tab) => t === "bs" || t === "tb" || t === "customers" || t === "aging";

export function ReportsPage() {
  const sp = useSearchParams();
  const [tab, setTab] = useState<Tab>((TABS.find((t) => t.id === sp.get("tab"))?.id ?? "pl") as Tab);
  const [fy] = useState(() => fyOf(today()));
  const [from, setFrom] = useState(fy[0]);
  const [to, setTo] = useState(fy[1]);
  const [asOf, setAsOf] = useState(today());
  const [got, setGot] = useState<{ key: string; data: unknown } | null>(null);
  const [err, setErr] = useState("");
  // Data is kept with the query it answers, so a tab never renders another tab's figures
  const key = `${tab}|${from}|${to}|${asOf}`;
  useEffect(() => {
    const type = tab === "customers" ? "customers" : tab;
    api(`/api/accounts/reports?type=${type}&from=${from}&to=${to}&asOf=${asOf}`).then((r) => {
      if (r.ok) { setGot({ key, data: r.data }); setErr(""); } else setErr((r.data as { error?: string }).error ?? "Couldn't load");
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = got?.key === key ? got.data : null;

  return (
    <Page wide>
      <PageHead title="Reports" sub="Straight from the books. Download any of them as CSV for your CA." />
      <div role="tablist" className="flex gap-1 overflow-x-auto rounded-xl border p-1 w-full sm:w-fit">
        {TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`px-3 py-1.5 rounded-lg text-sm whitespace-nowrap ${tab === t.id ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:text-foreground"}`}>{t.label}</button>)}
      </div>
      {pointInTime(tab) ? <PeriodPicker from={asOf} to={asOf} single onChange={(_, t) => setAsOf(t)} /> : <PeriodPicker from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />}
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {!data ? <div className="skeleton h-96 rounded-2xl" /> : (
        tab === "pl" ? <ProfitLoss d={data as PL} /> : tab === "bs" ? <BalanceSheet d={data as BS} /> : tab === "tb" ? <TrialBal d={data as TB} />
          : tab === "cf" ? <CashFlow d={data as CF} /> : tab === "aging" ? <AgingView d={data as Aging} /> : <PartiesView d={data as Parties} />
      )}
    </Page>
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

function PartiesView({ d }: { d: Parties }) {
  const total = d.rows.reduce((s, r) => s + r.balance, 0);
  const csv = () => downloadCsv(`customers-owe-${d.asOf}.csv`, [["Customer", "Balance"], ...d.rows.map((r) => [r.name, csvMoney(r.balance)])]);
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="flex px-4 pt-4"><p className="text-sm mr-auto">Total <span className="font-semibold tabular-nums">{inr(total)}</span> on {fmtDate(d.asOf)}</p><CsvButton onClick={csv} /></div>
      {!d.rows.length ? <p className="px-4 py-4 text-sm text-muted-foreground">Nobody owes you anything.</p> : (
        <table className="w-full text-sm"><tbody className="divide-y">
          {d.rows.sort((a, b) => b.balance - a.balance).map((r) => <tr key={r.name}><td className="px-4 py-2">{r.name}</td><td className="px-4 py-2 text-right"><Amt v={r.balance} /></td></tr>)}
        </tbody></table>
      )}
      <p className="px-4 py-3 text-xs text-muted-foreground border-t">Chase payments from <Link href="/invoicing/invoices?status=unpaid" className="text-indigo-600 hover:underline">Invoicing</Link>.</p>
    </section>
  );
}
