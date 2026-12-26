"use client";

import { PhoneHero } from "@/components/mobile/ui";
import { FollowUps } from "@/components/leads/follow-ups";
import { StatCard } from "@/components/ui/stat-card";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, BadgeIndianRupee, BellRing, ChevronRight, FilePlus2, FileText, Hourglass, PencilLine, Phone, ReceiptText, ThumbsUp, Wallet, Wrench } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { moduleOn } from "@/lib/modules";
import { formatINR } from "@/lib/gst";
import { StatusBadge, fmtDate, api, btnPrimary, btnGhost, useInvoiceRole, type ListItem } from "./shared";

type Dash = {
  outstanding: number; overdue: number; overdueCount: number; billedMonth: number; taxMonth: number; collectedMonth: number; drafts: number;
  aging: { current: number; d1_30: number; d31_60: number; d60: number };
  quotesOpen: number; quotesOpenValue: number; quotesAccepted: number;
  needsAttention: ListItem[]; recent: ListItem[];
};

const money = (p: number) => formatINR(p, { decimals: false });

export function InvoiceDashboard() {
  const role = useInvoiceRole();
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<Dash>("/api/invoices/dashboard").then((r) => (r.ok ? setD(r.data) : setErr(r.data.error ?? "Could not load"))); }, []);
  // Repair pack: finished jobs nobody has billed yet
  const { modules } = usePublicConfig();
  const repair = moduleOn(modules, "repair");
  const [unbilled, setUnbilled] = useState(0);
  useEffect(() => { if (repair) void api<{ unbilled?: number }>("/api/repair/summary").then((r) => r.ok && setUnbilled(r.data.unbilled ?? 0)); }, [repair]);

  if (err) return <div className="p-8"><p role="alert" className="text-sm text-red-500">{err}</p></div>;
  if (!d) return <div className="p-8"><div className="skeleton h-72 rounded-xl max-w-5xl mx-auto" /></div>;

  const ageTotal = d.aging.current + d.aging.d1_30 + d.aging.d31_60 + d.aging.d60;
  const buckets: [string, number, string][] = [
    ["Not yet due", d.aging.current, "bg-green-500"], ["1–30 days late", d.aging.d1_30, "bg-amber-500"],
    ["31–60 days late", d.aging.d31_60, "bg-orange-500"], ["60+ days late", d.aging.d60, "bg-red-500"],
  ];

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto w-full p-4 md:p-8 space-y-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto"><h1 className="text-2xl font-bold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Billing</h1><p className="text-sm text-muted-foreground">Money owed to you, and what to chase today.</p></div>
          {role && role !== "viewer" && <Link href="/invoicing/invoices/new?type=quote" className={`${role === "sales" ? btnPrimary : btnGhost} max-md:hidden`}><FileText className="w-4 h-4" /> New quote</Link>}
          {(role === "accountant" || role === "branch") && <Link href="/invoicing/invoices/new?type=invoice" className={`${btnPrimary} max-md:hidden`}><FilePlus2 className="w-4 h-4" /> New invoice</Link>}
        </div>

        <PhoneHero label="Money owed to you" value={money(d.outstanding)} note={d.overdueCount ? `${d.overdueCount} overdue` : undefined}
          bar={[{ label: "Not yet due", value: d.aging.current, color: "#22c55e" }, { label: "1–30 days late", value: d.aging.d1_30, color: "#f59e0b" }, { label: "31–60 days late", value: d.aging.d31_60, color: "#f97316" }, { label: "60+ days late", value: d.aging.d60, color: "#ef4444" }]}
          tiles={[{ label: "Overdue", value: money(d.overdue), tone: d.overdue ? "red" : undefined, href: "/invoicing/invoices?status=overdue" }, { label: "Billed this month", value: money(d.billedMonth) }, { label: "Collected", value: money(d.collectedMonth), tone: "green" }]} />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 max-md:hidden">
          <StatCard icon={Wallet} tone="blue" label="Outstanding" value={money(d.outstanding)} href="/invoicing/invoices?status=unpaid" />
          <StatCard icon={AlertTriangle} tone={d.overdue ? "red" : "green"} label="Overdue" value={money(d.overdue)} sub={d.overdueCount ? `${d.overdueCount} invoice${d.overdueCount > 1 ? "s" : ""}` : "None"} valueClass={d.overdue ? "text-red-600 dark:text-red-400" : ""} href="/invoicing/invoices?status=overdue" />
          <StatCard icon={ReceiptText} tone="violet" label="Billed this month" value={money(d.billedMonth)} sub={d.taxMonth ? `GST ${money(d.taxMonth)}` : undefined} />
          <StatCard icon={BadgeIndianRupee} tone="green" label="Collected this month" value={money(d.collectedMonth)} />
        </div>

        <FollowUps kinds="invoice,quote" />

        {/* Phones: who to chase, with a call and a one-tap reminder on each */}
        {repair && unbilled > 0 && (
          <Link href="/crm/repair?status=unbilled" className="md:hidden m-press phone-card flex items-center gap-3 p-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"><Wrench className="w-[18px] h-[18px]" /></span>
            <span className="flex-1"><span className="block font-semibold">{unbilled} repair{unbilled > 1 ? "s" : ""} not billed yet</span><span className="block text-xs text-muted-foreground">Finished jobs without an invoice</span></span>
            <ChevronRight className="w-4 h-4 text-muted-foreground/60" />
          </Link>
        )}
        <section className="md:hidden">
          <div className="flex items-baseline justify-between"><h2 className="m-group-label">{d.needsAttention.length ? "Chase these first" : "Nothing overdue 🎉"}</h2>{d.needsAttention.length > 0 && <Link href="/invoicing/invoices?status=overdue" className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">All overdue</Link>}</div>
          {d.needsAttention.length > 0 && (
            <ul className="phone-card divide-y divide-border/60 overflow-hidden">
              {d.needsAttention.map((r) => {
                const late = r.dueDate ? Math.max(0, Math.floor((Date.now() - Date.parse(r.dueDate)) / 864e5)) : 0;
                return (
                  <li key={r.id} className="flex items-center gap-2 py-2.5 pl-3.5 pr-2.5">
                    <Link href={`/invoicing/invoices/${r.id}`} className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{r.customerName}</span>
                      <span className="block truncate text-[13px]"><span className="font-semibold tabular-nums">{money(r.total - r.paid)}</span><span className="text-red-600 dark:text-red-400"> · {late ? `${late} day${late > 1 ? "s" : ""} late` : "due today"}</span></span>
                    </Link>
                    {r.customerPhone && <a href={`tel:${r.customerPhone}`} aria-label={`Call ${r.customerName}`} className="m-press grid size-10 shrink-0 place-items-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"><Phone className="w-[18px] h-[18px]" /></a>}
                    {role !== "viewer" && <Link href={`/invoicing/invoices/${r.id}?send=1`} aria-label={`Remind ${r.customerName}`} className="m-press inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-green-600 px-3.5 text-[13px] font-semibold text-white"><BellRing className="w-4 h-4" />Remind</Link>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="grid lg:grid-cols-2 gap-6 max-md:hidden">
          <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
            <h2 className="font-semibold">Who owes you, by age</h2>
            {ageTotal === 0 ? <p className="text-sm text-muted-foreground">Nothing outstanding.</p> : (
              <>
                <div className="flex h-3 rounded-full overflow-hidden bg-muted" role="img" aria-label="Outstanding amount by days late">
                  {buckets.map(([n, v, c]) => v > 0 && <div key={n} className={c} style={{ width: `${(v / ageTotal) * 100}%` }} title={`${n}: ${money(v)}`} />)}
                </div>
                <ul className="space-y-1.5 text-sm">
                  {buckets.map(([n, v, c]) => (
                    <li key={n} className="flex items-center gap-2"><span className={`w-2.5 h-2.5 rounded-full ${c}`} /><span className="mr-auto text-muted-foreground">{n}</span><span className="tabular-nums">{money(v)}</span></li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
            <h2 className="font-semibold flex items-center gap-2">{d.needsAttention.length > 0 && <AlertTriangle className="w-4 h-4 text-red-500" />} Chase these first</h2>
            {d.needsAttention.length === 0 ? <p className="text-sm text-muted-foreground">No overdue invoices. 🎉</p> : (
              <ul className="divide-y text-sm">
                {d.needsAttention.map((r) => (
                  <li key={r.id}><Link href={`/invoicing/invoices/${r.id}`} className="flex items-center gap-2 py-2 hover:bg-muted/50 -mx-2 px-2 rounded-lg">
                    <span className="min-w-0 mr-auto"><span className="block font-medium truncate">{r.customerName}</span><span className="text-xs text-muted-foreground">{r.number} · due {fmtDate(r.dueDate)}</span></span>
                    <span className="tabular-nums">{money(r.total - r.paid)}</span>
                  </Link></li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <StatCard icon={Hourglass} tone="amber" label="Quotes awaiting reply" value={String(d.quotesOpen)} sub={d.quotesOpen ? money(d.quotesOpenValue) : undefined} href="/invoicing/invoices?type=quote&status=sent" />
          <StatCard icon={ThumbsUp} tone="green" label="Quotes accepted" value={String(d.quotesAccepted)} href="/invoicing/invoices?type=quote&status=accepted" />
          <StatCard icon={PencilLine} tone="slate" label="Drafts to finish" value={String(d.drafts)} href="/invoicing/invoices?status=draft" />
        </div>

        <section className="rounded-xl border bg-card p-4 md:p-5 space-y-2">
          <div className="flex items-center"><h2 className="font-semibold mr-auto">Recent</h2><Link href="/invoicing/invoices" className="text-sm text-indigo-600 hover:underline">See all</Link></div>
          {d.recent.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet. Create your first invoice, or use the Invoice button on a lead.</p> : (
            <ul className="divide-y text-sm">
              {d.recent.map((r) => (
                <li key={r.id}><Link href={`/invoicing/invoices/${r.id}`} className="flex items-center gap-3 py-2 hover:bg-muted/50 -mx-2 px-2 rounded-lg">
                  <span className="min-w-0 flex-1"><span className="block font-medium truncate">{r.customerName}</span><span className="block text-xs text-muted-foreground truncate">{r.number} · {fmtDate(r.issueDate)}</span></span>
                  <span className="flex flex-col sm:flex-row items-end sm:items-center gap-1 sm:gap-3 shrink-0"><StatusBadge status={r.displayStatus} /><span className="tabular-nums sm:w-24 text-right font-medium">{money(r.total)}</span></span>
                </Link></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

