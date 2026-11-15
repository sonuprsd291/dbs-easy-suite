"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Landmark, Percent, Plus, ReceiptText, TrendingUp, Wallet } from "lucide-react";
import { StatCard } from "@/components/ui/stat-card";
import { Amt, Page, PageHead, api, btnGhost, btnPrimary, card, fmtDate, fyLabel, inr, useAcMeta } from "./shared";

type Dash = {
  today: string; fy: [string, string]; money: { id: string; name: string; sub: string; balance: number }[]; cashTotal: number;
  receivable: number; payable: number; income: number; expenses: number; profit: number;
  months: { month: string; income: number; expense: number }[]; gstDue: number; gstMonth: string; tdsPayable: number;
  billsDue: { id: string; number: string; vendorName: string; dueDate: string | null; due: number }[];
  topExpenses: { id: string; name: string; amount: number }[];
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function AccountsDashboard() {
  const router = useRouter();
  const { meta } = useAcMeta();
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!meta) return;
    if (meta.role === "staff") { router.replace("/accounts/expenses"); return; }
    api<Dash>("/api/accounts/dashboard").then((r) => (r.ok ? setD(r.data) : setErr(r.data.error ?? "Couldn't load")));
  }, [meta, router]);
  const canWrite = meta?.role === "accountant";
  const max = Math.max(1, ...(d?.months ?? []).flatMap((m) => [m.income, m.expense]));

  return (
    <Page wide>
      <PageHead title="Accounts" sub={d ? `${fyLabel(d.fy[0])} so far · books kept automatically from Invoicing, plus your expenses and bills` : "Your books at a glance"}>
        {canWrite && <>
          <Link href="/accounts/expenses/new?kind=bill" className={btnGhost}><Plus className="w-4 h-4" /> Bill</Link>
          <Link href="/accounts/expenses/new" className={btnPrimary}><Plus className="w-4 h-4" /> Expense</Link>
        </>}
      </PageHead>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {!d ? <div className="skeleton h-72 rounded-2xl" /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard icon={Wallet} tone="blue" label="Cash & bank" value={inr(d.cashTotal, false)} href="/accounts/banking" />
            <StatCard icon={ArrowDownLeft} tone="green" label="To receive" value={inr(d.receivable, false)} href="/accounts/reports?tab=customers" sub="From customers" />
            <StatCard icon={ArrowUpRight} tone="amber" label="To pay" value={inr(d.payable, false)} href="/accounts/reports?tab=aging" sub="To vendors" />
            <StatCard icon={TrendingUp} tone={d.profit >= 0 ? "violet" : "red"} label={`Profit, ${fyLabel(d.fy[0])}`} value={inr(d.profit, false)} href="/accounts/reports?tab=pl"
              valueClass={d.profit < 0 ? "text-red-600 dark:text-red-400" : ""} sub={`${inr(d.income, false)} in · ${inr(d.expenses, false)} out`} />
          </div>

          <div className="grid lg:grid-cols-[1.5fr_1fr] gap-5 items-start">
            <section className={`${card} p-4 md:p-5 space-y-4`}>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-semibold mr-auto">Income and expenses</h2>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="w-2.5 h-2.5 rounded-sm bg-indigo-500" />Income</span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />Expenses</span>
              </div>
              <div className="grid grid-cols-6 gap-2 h-44 items-end" role="img" aria-label="Income and expenses over the last six months">
                {d.months.map((m) => (
                  <div key={m.month} className="flex flex-col items-center gap-1.5 h-full justify-end group">
                    <div className="flex items-end gap-[3px] h-full w-full justify-center">
                      <div className="w-1/3 max-w-5 rounded-t-[4px] bg-indigo-500 transition-all" style={{ height: `${(m.income / max) * 100}%`, minHeight: m.income ? 2 : 0 }} title={`Income ${inr(m.income)}`} />
                      <div className="w-1/3 max-w-5 rounded-t-[4px] bg-amber-400 transition-all" style={{ height: `${(m.expense / max) * 100}%`, minHeight: m.expense ? 2 : 0 }} title={`Expenses ${inr(m.expense)}`} />
                    </div>
                    <span className="text-[11px] text-muted-foreground">{MON[Number(m.month.slice(5)) - 1]}</span>
                  </div>
                ))}
              </div>
              <table className="w-full text-sm sr-only"><tbody>{d.months.map((m) => <tr key={m.month}><td>{m.month}</td><td>{inr(m.income)}</td><td>{inr(m.expense)}</td></tr>)}</tbody></table>
            </section>

            <section className={`${card} p-4 md:p-5 space-y-3`}>
              <div className="flex items-center"><h2 className="font-semibold mr-auto">Money in your accounts</h2><Link href="/accounts/banking" className="text-sm text-indigo-600 hover:underline">Banking</Link></div>
              <ul className="divide-y">
                {d.money.map((m) => (
                  <li key={m.id}><Link href={`/accounts/banking/${m.id}`} className="flex items-center gap-3 py-2.5 hover:bg-muted/40 -mx-2 px-2 rounded-lg">
                    <span className={`tile-icon ${m.sub === "bank" ? "tone-blue" : "tone-green"}`}>{m.sub === "bank" ? <Landmark className="w-4 h-4" /> : <Wallet className="w-4 h-4" />}</span>
                    <span className="text-sm font-medium mr-auto truncate">{m.name}</span><Amt v={m.balance} dash={false} className="font-semibold" />
                  </Link></li>
                ))}
              </ul>
            </section>
          </div>

          <div className="grid md:grid-cols-3 gap-5 items-start">
            <section className={`${card} p-4 md:p-5 space-y-3`}>
              <div className="flex items-center"><h2 className="font-semibold mr-auto">Taxes</h2><Link href="/accounts/tax" className="text-sm text-indigo-600 hover:underline">GST & TDS</Link></div>
              <Link href="/accounts/tax" className="flex items-center gap-3 rounded-xl bg-muted/50 p-3">
                <span className="tile-icon tone-violet"><Percent className="w-4 h-4" /></span>
                <span className="mr-auto"><span className="block text-sm font-medium">GST to pay</span><span className="block text-xs text-muted-foreground">{MON[Number(d.gstMonth.slice(5)) - 1]} {d.gstMonth.slice(0, 4)}, after input credit</span></span>
                <span className="font-semibold tabular-nums">{inr(d.gstDue)}</span>
              </Link>
              <Link href="/accounts/tax?tab=tds" className="flex items-center gap-3 rounded-xl bg-muted/50 p-3">
                <span className="tile-icon tone-amber"><Percent className="w-4 h-4" /></span>
                <span className="mr-auto"><span className="block text-sm font-medium">TDS to deposit</span><span className="block text-xs text-muted-foreground">Deducted from vendors</span></span>
                <span className="font-semibold tabular-nums">{inr(d.tdsPayable)}</span>
              </Link>
            </section>
            <section className={`${card} p-4 md:p-5 space-y-3`}>
              <div className="flex items-center"><h2 className="font-semibold mr-auto">Bills to pay</h2><Link href="/accounts/expenses?status=unpaid" className="text-sm text-indigo-600 hover:underline">All</Link></div>
              {!d.billsDue.length ? <p className="text-sm text-muted-foreground">No unpaid bills.</p> : (
                <ul className="divide-y">{d.billsDue.map((b) => (
                  <li key={b.id}><Link href={`/accounts/expenses/${b.id}`} className="flex items-center gap-2 py-2 text-sm hover:bg-muted/40 -mx-2 px-2 rounded-lg">
                    <span className="min-w-0 mr-auto"><span className="block truncate font-medium">{b.vendorName}</span>
                      <span className={`block text-xs ${b.dueDate && b.dueDate < d.today ? "text-red-600" : "text-muted-foreground"}`}>{b.dueDate ? `Due ${fmtDate(b.dueDate)}` : b.number}</span></span>
                    <span className="tabular-nums">{inr(b.due)}</span>
                  </Link></li>
                ))}</ul>
              )}
            </section>
            <section className={`${card} p-4 md:p-5 space-y-3`}>
              <div className="flex items-center"><h2 className="font-semibold mr-auto">Biggest expenses</h2><Link href="/accounts/reports?tab=pl" className="text-sm text-indigo-600 hover:underline">P&amp;L</Link></div>
              {!d.topExpenses.length ? (
                <div className="text-sm text-muted-foreground space-y-2"><p>No expenses recorded this year yet.</p>
                  {canWrite && <Link href="/accounts/expenses/new" className={btnGhost}><ReceiptText className="w-4 h-4" /> Add an expense</Link>}</div>
              ) : (
                <ul className="space-y-2.5">{d.topExpenses.map((e) => (
                  <li key={e.id} className="space-y-1">
                    <div className="flex text-sm"><Link href={`/accounts/ledger/${e.id}`} className="mr-auto truncate hover:underline">{e.name}</Link><span className="tabular-nums">{inr(e.amount, false)}</span></div>
                    <div className="h-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-amber-400" style={{ width: `${(e.amount / d.topExpenses[0].amount) * 100}%` }} /></div>
                  </li>
                ))}</ul>
              )}
            </section>
          </div>
        </>
      )}
    </Page>
  );
}
