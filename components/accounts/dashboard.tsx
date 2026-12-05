"use client";

import { PhoneHero } from "@/components/mobile/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CreditCard, Landmark, Percent, Plus, Wallet } from "lucide-react";
import { Amt, Page, PageHead, api, btnGhost, btnPrimary, card, fyLabel, inr, useAcMeta } from "./shared";

type Aging = { total: number; buckets: Record<string, number>; count: number };
type Dash = {
  today: string; fy: [string, string]; money: { id: string; name: string; sub: string; balance: number }[];
  receivables: Aging; payables: Aging; cashflow: { opening: number; incoming: number; outgoing: number; closing: number };
  months: { month: string; income: number; expense: number; incoming: number; outgoing: number; cash: number | null }[];
  income: number; expenses: number; profit: number; topExpenses: { id: string; name: string; amount: number }[];
  gstDue: number; gstMonth: string; tdsPayable: number;
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const mon = (m: string) => MON[Number(m.slice(5)) - 1];
/** Short money for chart axes: ₹1.2L, ₹3.4Cr, ₹12K. */
const short = (p: number) => { const r = Math.abs(p / 100), s = p < 0 ? "−" : ""; return r >= 1e7 ? `${s}₹${(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `${s}₹${(r / 1e5).toFixed(1)}L` : r >= 1e3 ? `${s}₹${(r / 1e3).toFixed(0)}K` : `${s}₹${r.toFixed(0)}`; };

/** Accounts home, laid out like Zoho Books. */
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

  return (
    <Page wide>
      <PageHead title="Dashboard" sub={d ? `${fyLabel(d.fy[0])} · books kept from Invoicing, Banking, Expenses and Bills` : "Your books at a glance"}>
        {canWrite && <>
          <Link href="/accounts/journals/new" className={btnGhost}><Plus className="w-4 h-4" /> Journal</Link>
          <Link href="/accounts/expenses/new?kind=bill" data-phone-hide className={btnGhost}><Plus className="w-4 h-4" /> Bill</Link>
          <Link href="/accounts/expenses/new" data-phone-hide className={btnPrimary}><Plus className="w-4 h-4" /> Expense</Link>
        </>}
      </PageHead>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {!d ? <div className="skeleton h-96 rounded-2xl" /> : (
        <>
          <PhoneHero label="Cash and bank today" value={short(d.cashflow.closing)} note={`${fyLabel(d.fy[0])}`}
            tiles={[{ label: "To receive", value: short(d.receivables.total), href: "/accounts/reports?tab=ar" }, { label: "To pay", value: short(d.payables.total), tone: "amber", href: "/accounts/reports?tab=aging" }, { label: "In this FY", value: `+${short(d.cashflow.incoming)}`, tone: "green" }]} />
          <div className="grid lg:grid-cols-2 gap-5">
            <AgingCard title="Total receivables" sub="Unpaid invoices" a={d.receivables} href="/accounts/reports?tab=ar" newHref="/invoicing/invoices/new?type=invoice" newLabel="New invoice" canWrite={canWrite} />
            <AgingCard title="Total payables" sub="Unpaid bills" a={d.payables} href="/accounts/reports?tab=aging" newHref="/accounts/expenses/new?kind=bill" newLabel="New bill" canWrite={canWrite} />
          </div>

          <section className={`${card} p-4 md:p-5`}>
            <h2 className="font-semibold">Cash flow</h2>
            <div className="grid lg:grid-cols-[1fr_220px] gap-5 mt-3">
              <CashChart months={d.months} />
              <dl className="space-y-3 text-sm self-center">
                <Stat label={`Cash as on ${fmtShort(d.fy[0])}`} v={d.cashflow.opening} />
                <Stat label="Incoming" v={d.cashflow.incoming} tone="text-green-700 dark:text-green-400" sign="+" />
                <Stat label="Outgoing" v={d.cashflow.outgoing} tone="text-red-600 dark:text-red-400" sign="−" />
                <Stat label={`Cash as on ${fmtShort(d.today)}`} v={d.cashflow.closing} bold />
              </dl>
            </div>
          </section>

          <div className="grid lg:grid-cols-[1.5fr_1fr] gap-5 items-start">
            <section className={`${card} p-4 md:p-5 space-y-3`}>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-semibold mr-auto">Income and expense</h2>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />Income</span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="w-2.5 h-2.5 rounded-sm bg-rose-400" />Expense</span>
              </div>
              <IncomeChart months={d.months} />
              <div className="grid grid-cols-3 gap-3 border-t pt-3 text-sm">
                <div><p className="text-xs text-muted-foreground">Total income</p><p className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{inr(d.income, false)}</p></div>
                <div><p className="text-xs text-muted-foreground">Total expenses</p><p className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">{inr(d.expenses, false)}</p></div>
                <div><p className="text-xs text-muted-foreground">Net profit</p><p className="font-semibold tabular-nums"><Amt v={d.profit} dash={false} /></p></div>
              </div>
            </section>
            <section className={`${card} p-4 md:p-5 space-y-3`}>
              <div className="flex items-center"><h2 className="font-semibold mr-auto">Top expenses</h2><span className="text-xs text-muted-foreground">{fyLabel(d.fy[0])}</span></div>
              {!d.topExpenses.length ? <p className="text-sm text-muted-foreground">No expenses this year yet.</p> : (
                <ul className="space-y-2.5">{d.topExpenses.map((e, i) => (
                  <li key={e.id} className="space-y-1">
                    <div className="flex text-sm gap-2"><span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${DOTS[i % DOTS.length]}`} /><Link href={`/accounts/ledger/${e.id}`} className="mr-auto truncate hover:underline">{e.name}</Link><span className="tabular-nums">{inr(e.amount, false)}</span></div>
                    <div className="h-1.5 rounded-full bg-muted overflow-hidden ml-4"><div className={`h-full rounded-full ${DOTS[i % DOTS.length]}`} style={{ width: `${(e.amount / d.topExpenses[0].amount) * 100}%` }} /></div>
                  </li>
                ))}</ul>
              )}
            </section>
          </div>

          <div className="grid lg:grid-cols-[1.5fr_1fr] gap-5 items-start">
            <section className={`${card} overflow-hidden`}>
              <div className="flex items-center px-4 md:px-5 pt-4 pb-2"><h2 className="font-semibold mr-auto">Bank and credit cards</h2><Link href="/accounts/banking" className="text-sm text-indigo-600 hover:underline">Banking</Link></div>
              <ul className="divide-y">{d.money.map((m) => (
                <li key={m.id}><Link href={`/accounts/banking/${m.id}`} className="flex items-center gap-3 px-4 md:px-5 py-2.5 hover:bg-muted/40">
                  <span className={`tile-icon ${m.sub === "bank" ? "tone-blue" : m.sub === "credit_card" ? "tone-violet" : "tone-green"}`}>{m.sub === "bank" ? <Landmark className="w-4 h-4" /> : m.sub === "credit_card" ? <CreditCard className="w-4 h-4" /> : <Wallet className="w-4 h-4" />}</span>
                  <span className="text-sm font-medium mr-auto truncate">{m.name}</span><Amt v={m.balance} dash={false} className="font-semibold" />
                </Link></li>
              ))}</ul>
            </section>
            <section className={`${card} p-4 md:p-5 space-y-2`}>
              <h2 className="font-semibold">Taxes</h2>
              <Link href="/accounts/tax" className="flex items-center gap-3 rounded-xl bg-muted/50 p-3">
                <span className="tile-icon tone-violet"><Percent className="w-4 h-4" /></span>
                <span className="mr-auto"><span className="block text-sm font-medium">GST to pay</span><span className="block text-xs text-muted-foreground">{mon(d.gstMonth)} {d.gstMonth.slice(0, 4)}, after input credit</span></span>
                <span className="font-semibold tabular-nums">{inr(d.gstDue)}</span>
              </Link>
              <Link href="/accounts/tds" className="flex items-center gap-3 rounded-xl bg-muted/50 p-3">
                <span className="tile-icon tone-amber"><Percent className="w-4 h-4" /></span>
                <span className="mr-auto"><span className="block text-sm font-medium">TDS to deposit</span><span className="block text-xs text-muted-foreground">Held back from vendors</span></span>
                <span className="font-semibold tabular-nums">{inr(d.tdsPayable)}</span>
              </Link>
            </section>
          </div>
        </>
      )}
    </Page>
  );
}

const DOTS = ["bg-indigo-500", "bg-sky-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-violet-500"];
const fmtShort = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
function Stat({ label, v, tone = "", sign = "", bold }: { label: string; v: number; tone?: string; sign?: string; bold?: boolean }) {
  return <div className="flex justify-between gap-3 lg:block"><dt className="text-xs text-muted-foreground">{label}</dt><dd className={`tabular-nums ${bold ? "text-lg font-bold" : "font-semibold"} ${tone}`}>{sign}{inr(v)}</dd></div>;
}

/** Receivables / payables: total, a current-vs-overdue bar, and overdue by age (as on Zoho Books' home). */
function AgingCard({ title, sub, a, href, newHref, newLabel, canWrite }: { title: string; sub: string; a: Aging; href: string; newHref: string; newLabel: string; canWrite: boolean }) {
  const cur = a.buckets.current ?? 0, over = a.total - cur;
  const pct = a.total ? (cur / a.total) * 100 : 0;
  const late: [string, string][] = [["1-15", "1-15 days"], ["16-30", "16-30 days"], ["31-45", "31-45 days"], ["45+", "Above 45 days"]];
  return (
    <section className={`${card} p-4 md:p-5 space-y-3`}>
      <div className="flex items-start gap-2">
        <div className="mr-auto"><h2 className="font-semibold">{title}</h2><p className="text-xs text-muted-foreground">{sub} {inr(a.total)} · {a.count}</p></div>
        {canWrite && <Link href={newHref} className="text-sm text-indigo-600 hover:underline flex items-center gap-1"><Plus className="w-3.5 h-3.5" />{newLabel}</Link>}
      </div>
      <Link href={href} className="block space-y-3" aria-label={`${title} by age`}>
        <div className="h-2.5 rounded-full overflow-hidden bg-orange-400/80 flex" role="img" aria-label={`Current ${inr(cur)}, overdue ${inr(over)}`}>
          <div className="h-full bg-sky-500" style={{ width: `${a.total ? pct : 0}%` }} />
          {!a.total && <div className="h-full w-full bg-muted" />}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div><p className="text-[11px] uppercase tracking-wide text-sky-700 dark:text-sky-400 font-semibold">Current</p><p className="font-semibold tabular-nums">{inr(cur, false)}</p></div>
          {late.map(([k, l]) => (
            <div key={k} className="sm:border-l sm:pl-3"><p className="text-[11px] uppercase tracking-wide text-orange-600 dark:text-orange-400 font-semibold">Overdue</p><p className="font-semibold tabular-nums">{inr(a.buckets[k] ?? 0, false)}</p><p className="text-[11px] text-muted-foreground">{l}</p></div>
          ))}
        </div>
      </Link>
    </section>
  );
}

/** Month-end cash and bank balance across the financial year. */
function CashChart({ months }: { months: Dash["months"] }) {
  const pts = months.map((m, i) => ({ i, v: m.cash, m: m.month })).filter((p): p is { i: number; v: number; m: string } => p.v !== null);
  const vals = pts.map((p) => p.v);
  const max = Math.max(1, ...vals), min = Math.min(0, ...vals), span = max - min || 1;
  const W = 600, H = 200, padL = 52, padB = 22, iw = W - padL - 22, ih = H - padB - 10;
  const x = (i: number) => padL + (iw * i) / 11, y = (v: number) => 10 + ih - ((v - min) / span) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + span * f);
  const path = pts.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[440px] h-auto" role="img" aria-label="Cash balance at the end of each month">
        {ticks.map((v) => <g key={v}><line x1={padL} x2={W - 8} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth={1} /><text x={padL - 6} y={y(v) + 3} textAnchor="end" className="fill-muted-foreground" fontSize={10}>{short(v)}</text></g>)}
        {months.map((m, i) => <text key={m.month} x={x(i)} y={H - 6} textAnchor="middle" className="fill-muted-foreground" fontSize={10}>{mon(m.month)}</text>)}
        {pts.length > 1 && <path d={`${path} L${x(pts[pts.length - 1].i)},${y(min)} L${x(pts[0].i)},${y(min)} Z`} className="fill-sky-500/10" />}
        <path d={path} fill="none" className="stroke-sky-500" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={3.5} className="fill-sky-500 stroke-card" strokeWidth={2}><title>{`${mon(p.m)}: ${inr(p.v)}`}</title></circle>)}
      </svg>
    </div>
  );
}

/** Income and expense per month across the financial year. */
function IncomeChart({ months }: { months: Dash["months"] }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  return (
    <div className="grid grid-cols-12 gap-1.5 h-48 items-end" role="img" aria-label="Income and expense per month">
      {months.map((m) => (
        <div key={m.month} className="flex flex-col items-center gap-1.5 h-full justify-end min-w-0">
          <div className="flex items-end gap-[2px] h-full w-full justify-center">
            <div className="w-[40%] max-w-4 rounded-t-[3px] bg-emerald-500" style={{ height: `${(m.income / max) * 100}%`, minHeight: m.income ? 2 : 0 }} title={`${mon(m.month)} income ${inr(m.income)}`} />
            <div className="w-[40%] max-w-4 rounded-t-[3px] bg-rose-400" style={{ height: `${(m.expense / max) * 100}%`, minHeight: m.expense ? 2 : 0 }} title={`${mon(m.month)} expense ${inr(m.expense)}`} />
          </div>
          <span className="text-[10px] text-muted-foreground">{mon(m.month)}</span>
        </div>
      ))}
    </div>
  );
}
