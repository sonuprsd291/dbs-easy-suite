"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, FilePlus2, FileText } from "lucide-react";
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
          <div className="mr-auto"><h1 className="text-2xl font-bold">Billing</h1><p className="text-sm text-muted-foreground">Money owed to you, and what to chase today.</p></div>
          {role && role !== "viewer" && <Link href="/invoicing/invoices/new?type=quote" className={role === "sales" ? btnPrimary : btnGhost}><FileText className="w-4 h-4" /> New quote</Link>}
          {role === "accountant" && <Link href="/invoicing/invoices/new?type=invoice" className={btnPrimary}><FilePlus2 className="w-4 h-4" /> New invoice</Link>}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Tile label="Outstanding" value={money(d.outstanding)} />
          <Tile label="Overdue" value={money(d.overdue)} sub={d.overdueCount ? `${d.overdueCount} invoice${d.overdueCount > 1 ? "s" : ""}` : "None"} tone={d.overdue ? "text-red-600 dark:text-red-400" : ""} />
          <Tile label="Billed this month" value={money(d.billedMonth)} sub={d.taxMonth ? `GST ${money(d.taxMonth)}` : undefined} />
          <Tile label="Collected this month" value={money(d.collectedMonth)} />
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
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

        <div className="grid sm:grid-cols-3 gap-3">
          <Tile label="Quotes waiting for a reply" value={String(d.quotesOpen)} sub={d.quotesOpen ? money(d.quotesOpenValue) : undefined} />
          <Tile label="Quotes accepted" value={String(d.quotesAccepted)} />
          <Tile label="Drafts to finish" value={String(d.drafts)} />
        </div>

        <section className="rounded-xl border bg-card p-4 md:p-5 space-y-2">
          <div className="flex items-center"><h2 className="font-semibold mr-auto">Recent</h2><Link href="/invoicing/invoices" className="text-sm text-indigo-600 hover:underline">See all</Link></div>
          {d.recent.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet. Create your first invoice, or use the Invoice button on a lead.</p> : (
            <ul className="divide-y text-sm">
              {d.recent.map((r) => (
                <li key={r.id}><Link href={`/invoicing/invoices/${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 hover:bg-muted/50 -mx-2 px-2 rounded-lg">
                  <span className="min-w-0 mr-auto"><span className="block font-medium truncate">{r.customerName}</span><span className="text-xs text-muted-foreground">{r.number} · {fmtDate(r.issueDate)}</span></span>
                  <StatusBadge status={r.displayStatus} /><span className="tabular-nums w-24 text-right">{money(r.total)}</span>
                </Link></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-xl font-semibold tabular-nums mt-1 ${tone ?? ""}`}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}
