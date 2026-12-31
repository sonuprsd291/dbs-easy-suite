"use client";

/** Every number in detail: over time, step by step, what failed, and side by side. The overview has the short version. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { BarChart3, Download } from "lucide-react";
import { downloadCsv } from "@/components/accounts/shared";
import { ChartCard, HBars, LineChart } from "@/components/dashboard/charts";
import { api, Empty, ghost, Metric, Notice, Page, pct, rupees, Seg, Title, type Results } from "@/components/marketing/shared";
import { costText, type Cost } from "./shared";

type Row = { id: string; name: string; href?: string; sent: number; delivered: number; read: number; replied: number; optedOut: number; failed: number; unreported: number; cost: Cost; results: Results; perLead: number | null };
type By = "message" | "template" | "audience";
type Data = { days: number; weekly: boolean; total: Row; trend: { label: string; sent: number; read: number; replied: number }[]; failures: { reason: string; n: number }[]; by: Record<By, Row[]> };
type Days = "7" | "30" | "90";

const num = (n: number) => n.toLocaleString("en-IN");
const paise = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const HEAD: Record<By, string> = { message: "Broadcast or series", template: "Template", audience: "Who it went to" };

export function WaAnalytics() {
  const [days, setDays] = useState<Days>("30");
  const [by, setBy] = useState<By>("message");
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let on = true;
    void api<Data>(`/api/wa/analytics?days=${days}`).then((r) => { if (!on) return; if (r.ok) setData(r.data); else setMsg({ ok: false, text: r.data.error ?? "Couldn't load the numbers" }); });
    return () => { on = false; };
  }, [days]);
  const t = data?.total, rows = data?.by[by] ?? [], cost = t && costText(t.cost);
  const quiet = !!data && !Object.values(data.by).some((x) => x.length);
  const csv = () => downloadCsv(`whatsapp-${by}-${days}-days.csv`, [
    [HEAD[by], "Sent", "Delivered", "Read", "Replied", "Opted out", "Not delivered", "New leads", "Deals won", "Payments", "Meta's charge (estimate)", "Cost per lead"],
    ...rows.map((r) => [r.name, r.sent, r.delivered, r.read, r.replied, r.optedOut, r.failed, r.results.leads, r.results.won, r.results.revenue, r.cost.charged && !r.cost.unknown && !r.unreported ? r.cost.rupees.toFixed(2) : null, r.perLead?.toFixed(2)]),
  ]);
  return (
    <Page wide>
      <Title title="Analytics" eyebrow="WhatsApp marketing" actions={!quiet && data && <button type="button" onClick={csv} className={`max-md:hidden ${ghost}`}><Download className="w-4 h-4" /> Download</button>} />
      <div className="max-w-60"><Seg<Days> label="Period" value={days} onChange={setDays} items={[{ id: "7", label: "7 days" }, { id: "30", label: "30 days" }, { id: "90", label: "90 days" }]} /></div>
      {!data || !t ? <div className="phone-card h-64 animate-pulse" /> : quiet ? <Empty icon={BarChart3} title="Nothing to show yet" text={`Nothing was sent in the last ${data.days} days.`} /> : (
        <div className="viz-root space-y-5">
          <ChartCard title="Messages over time" subtitle={data.weekly ? "Each point is a week, by when it was sent" : "By the day it was sent"}
            table={{ head: [data.weekly ? "Week from" : "Day", "Sent", "Read", "Replied"], rows: data.trend.map((x) => [x.label, x.sent, x.read, x.replied]) }}>
            <LineChart data={data.trend} series={[{ key: "sent", label: "Sent", color: "var(--s1)" }, { key: "read", label: "Read", color: "var(--s2)" }]} />
          </ChartCard>
          <div className="grid gap-4 md:grid-cols-2">
            <ChartCard title="How far messages got" subtitle="Some people hide read receipts, so more may have read">
              <HBars max={Math.max(1, t.sent)} rows={([["Sent", t.sent], ["Delivered", t.delivered], ["Read", t.read], ["Replied", t.replied]] as const).map(([label, value]) => ({ label, value, display: label === "Sent" ? num(value) : `${num(value)} (${pct(value, t.sent)})` }))} />
            </ChartCard>
            <ChartCard title="Why messages weren't delivered" subtitle={t.failed ? `${num(t.failed)} in this period` : undefined}>
              {data.failures.length ? (
                <ul className="divide-y text-sm">{data.failures.map((f) => <li key={f.reason} className="flex items-start gap-3 py-2"><span className="min-w-0 flex-1 break-words">{f.reason}</span><span className="font-semibold tabular-nums">{num(f.n)}</span></li>)}</ul>
              ) : <p className="text-sm text-muted-foreground">No failures reported.</p>}
            </ChartCard>
          </div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Metric label="Meta's charge" value={cost?.value ?? "–"} sub={[cost?.sub, t.unreported ? `${num(t.unreported)} delivered with no charge reported yet` : ""].filter(Boolean).join(". ") || "Meta hasn't reported a charge"} />
            {t.results.leads != null && <Metric label="Cost per lead" value={t.perLead != null ? paise(t.perLead) : "–"} sub={t.results.leads && t.perLead == null ? "Shows once every charge is known" : `${num(t.results.leads)} new lead${t.results.leads === 1 ? "" : "s"}`} />}
            {t.results.revenue != null && <Metric label="Payments" value={rupees(t.results.revenue)} sub={`${num(t.results.sales ?? 0)} invoice${t.results.sales === 1 ? "" : "s"}, incl. GST`} />}
            <Metric label="Opted out" value={num(t.optedOut)} sub={`${pct(t.optedOut, t.sent)} of messages`} />
          </div>
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Compare</h2>
              <div className="w-full max-w-80"><Seg<By> label="Compare by" value={by} onChange={setBy} items={[{ id: "message", label: "Message" }, { id: "template", label: "Template" }, { id: "audience", label: "Audience" }]} /></div>
            </div>
            <Table rows={rows} head={HEAD[by]} />
            <p className="text-xs text-muted-foreground">Leads and sales count in the period they came in, within 30 days of a reply or 7 days of a read, so they can follow a message sent earlier. The last message someone acted on gets the credit.</p>
          </section>
        </div>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function Table({ rows, head }: { rows: Row[]; head: string }) {
  const crm = rows.some((r) => r.results.leads != null), billing = rows.some((r) => r.results.revenue != null);
  const cols: { h: string; v: (r: Row) => string }[] = [
    { h: "Sent", v: (r) => num(r.sent) }, { h: "Read", v: (r) => pct(r.read, r.sent) }, { h: "Replied", v: (r) => pct(r.replied, r.sent) }, { h: "Opted out", v: (r) => num(r.optedOut) }, { h: "Failed", v: (r) => num(r.failed) },
    ...(crm ? [{ h: "Leads", v: (r: Row) => num(r.results.leads ?? 0) }] : []), ...(billing ? [{ h: "Payments", v: (r: Row) => rupees(r.results.revenue ?? 0) }] : []),
    { h: "Charge", v: (r) => costText(r.cost)?.value ?? "–" }, ...(crm ? [{ h: "Per lead", v: (r: Row) => (r.perLead != null ? paise(r.perLead) : "–") }] : []),
  ];
  const name = (r: Row) => (r.href ? <Link href={r.href} className="font-semibold hover:underline">{r.name}</Link> : <span className="font-semibold">{r.name}</span>);
  return (
    <>
      <div className="phone-card overflow-x-auto max-md:hidden">
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="border-b text-xs text-muted-foreground"><th scope="col" className="px-4 py-2.5 text-left font-medium">{head}</th>{cols.map((c) => <th key={c.h} scope="col" className="px-3 py-2.5 text-right font-medium">{c.h}</th>)}</tr></thead>
          <tbody className="divide-y">{rows.map((r) => <tr key={r.id}><th scope="row" className="max-w-56 truncate px-4 py-2.5 text-left font-normal">{name(r)}</th>{cols.map((c) => <td key={c.h} className="whitespace-nowrap px-3 py-2.5 text-right">{c.v(r)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <ul className="phone-card divide-y md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="space-y-2 px-4 py-3">
            <p className="truncate">{name(r)}</p>
            <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm tabular-nums">{cols.map((c) => <div key={c.h}><dt className="text-xs text-muted-foreground">{c.h}</dt><dd className="font-medium">{c.v(r)}</dd></div>)}</dl>
          </li>
        ))}
      </ul>
    </>
  );
}
