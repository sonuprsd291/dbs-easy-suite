"use client";

import { w } from "@/lib/words";
import { IndianRupee, Layers, Percent, Scale, Trophy, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { Dropdown } from "@/components/ui/dropdown";
import { useTeam } from "@/components/auth/use-team";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { useCustomFields } from "@/components/custom-fields/custom-field-input";
import { fieldDefs } from "@/lib/lead-fields";
import type { Stats } from "@/lib/stats";
import { ChartCard, Columns, Delta, Empty, HBars, Heatmap, LineChart, StatTile, fmtInt, fmtMoney } from "./charts";
import { LeadInsightsPanel } from "./lead-insights-panel";

const RANGES = [
  { v: "7d", label: "7 days", long: "previous 7 days" },
  { v: "30d", label: "30 days", long: "previous 30 days" },
  { v: "90d", label: "90 days", long: "previous 90 days" },
  { v: "12m", label: "12 months", long: "previous 12 months" },
  { v: "all", label: "All time", long: "" },
];
const HIDDEN_FIELDS = new Set(["name", "phone", "email", "gclid", "fbclid", "value", "createdAt", "updatedAt", "zip", "company", "landingPage"]);

export function Dashboard() {
  const [range, setRange] = useState("30d");
  const [owner, setOwner] = useState("all");
  const [breakdown, setBreakdown] = useState("source");
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const team = useTeam();
  const { user } = useCurrentUser();
  const custom = useCustomFields();

  useEffect(() => {
    let alive = true;
    setBusy(true);
    const q = new URLSearchParams({ range, owner, breakdown, tz: String(-new Date().getTimezoneOffset()) });
    fetch(`/api/dashboard?${q}`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error("Could not load the dashboard"); return r.json(); })
      .then((d) => { if (alive) { setData(d); setError(""); } })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setBusy(false));
    return () => { alive = false; };
  }, [range, owner, breakdown]);

  const owners = [
    { value: "all", label: "Everyone" },
    { value: "me", label: w("My leads") },
    { value: "none", label: "Unassigned" },
    ...team.filter((t) => t.id !== user?.id).map((t) => ({ value: t.id, label: t.name })),
  ];
  const breakdownOptions = useMemo(() => [
    { value: "source", label: "Source" }, { value: "stage", label: "Stage" }, { value: "owner", label: "Owner" },
    ...fieldDefs(custom).filter((d) => !HIDDEN_FIELDS.has(d.key) && d.key !== "source").map((d) => ({ value: d.key, label: d.label })),
  ], [custom]);

  const r = RANGES.find((x) => x.v === range)!;
  const k = data?.kpis;
  const vs = r.long ? `vs ${r.long}` : "";

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="viz-root max-w-7xl mx-auto p-4 md:p-6 space-y-4">
          <header className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold mr-auto max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Dashboard</h1>
            <div role="group" aria-label="Date range" className="inline-flex rounded-lg border bg-card p-0.5 text-sm">
              {RANGES.map((x) => (
                <button key={x.v} onClick={() => setRange(x.v)} aria-pressed={range === x.v}
                  className={`px-3 py-1.5 rounded-md transition-colors ${range === x.v ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:text-foreground"}`}>{x.label}</button>
              ))}
            </div>
            {user?.role === "admin" && <div className="w-40"><Dropdown size="sm" aria-label="Owner" value={owner} onChange={setOwner} options={owners} menuWidth="content" /></div>}
          </header>

          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          {!data && !error && <Skeleton />}

          {data && k && (
            <div className={`space-y-4 transition-opacity ${busy ? "opacity-60" : ""}`}>
              {k.totalLeads === 0 && <Empty>{w("No leads yet. Add one, or connect your website form, Meta or WhatsApp, and the charts fill in.")}</Empty>}

              <div className="grid gap-3 grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <StatTile icon={UserPlus} tone="blue" label={w("New leads")} value={fmtInt(k.cur.leads)} spark={data.series.map((s) => s.leads)} sub={<Delta cur={k.cur.leads} prev={k.prev?.leads} label={vs} />} />
                <StatTile icon={Trophy} tone="green" label="Deals won" value={fmtInt(k.cur.won)} sub={<Delta cur={k.cur.won} prev={k.prev?.won} label={vs} />} />
                <StatTile icon={IndianRupee} tone="violet" label="Revenue won" value={fmtMoney(k.cur.wonValue)} spark={data.series.map((s) => s.wonValue)} sub={<Delta cur={k.cur.wonValue} prev={k.prev?.wonValue} label={vs} />} />
                <StatTile icon={Percent} tone="amber" label="Win rate" value={k.cur.winRate === null ? "—" : `${k.cur.winRate.toFixed(0)}%`} sub={k.cur.winRate === null ? <span className="text-xs text-muted-foreground">No closed deals yet</span> : <span className="text-xs text-muted-foreground tnum">{k.cur.won} won · {k.cur.lost} lost</span>} />
                <StatTile icon={Scale} tone="slate" label="Avg deal size" value={k.cur.avgDeal === null ? "—" : fmtMoney(k.cur.avgDeal)} sub={<Delta cur={k.cur.avgDeal} prev={k.prev?.avgDeal} label={vs} />} />
                <StatTile icon={Layers} tone="blue" label="Open pipeline" value={fmtMoney(k.pipelineValue)} sub={<span className="text-xs text-muted-foreground tnum">{fmtInt(k.openLeads)} open leads now</span>} />
              </div>

              <div className="grid gap-4 lg:grid-cols-5">
                <ChartCard className="lg:col-span-3" title={w("Leads and wins over time")} subtitle={`New leads and won deals per ${data.range.unit}`}
                  table={{ head: ["Period", w("New leads"), "Won", "Lost", "Revenue won"], rows: data.series.map((s) => [s.label, s.leads, s.won, s.lost, fmtMoney(s.wonValue)]) }}>
                  <LineChart data={data.series} series={[{ key: "leads", label: w("New leads"), color: "var(--s1)" }, { key: "won", label: "Deals won", color: "var(--s2)" }]} />
                </ChartCard>
                <ChartCard className="lg:col-span-2" title="Pipeline right now" subtitle={w("Leads in each stage today")}
                  table={{ head: ["Stage", w("Leads"), "Value"], rows: data.stages.map((s) => [s.name, s.count, fmtMoney(s.value)]) }}>
                  {data.stages.length ? <HBars rows={data.stages.map((s) => ({ label: s.name, value: s.count, note: fmtMoney(s.value) }))} /> : <Empty />}
                </ChartCard>
              </div>

              <div className="grid gap-4 lg:grid-cols-5">
                <ChartCard className="lg:col-span-2" title="Revenue won" subtitle={`Value of deals won per ${data.range.unit}`}
                  table={{ head: ["Period", "Deals", "Revenue"], rows: data.series.map((s) => [s.label, s.won, fmtMoney(s.wonValue)]) }}>
                  <Columns name="Revenue won (₹)" data={data.series.map((s) => ({ label: s.label, value: s.wonValue }))} format={fmtMoney} />
                </ChartCard>
                <ChartCard className="lg:col-span-3" title={w("Lead sources")} subtitle={w("Where new leads came from")}
                  table={{ head: ["Source", w("Leads"), "Won", "Revenue"], rows: data.sources.map((s) => [s.label, s.leads, s.won, fmtMoney(s.value)]) }}>
                  {data.sources.length ? <HBars rows={data.sources.map((s) => ({ label: s.label, value: s.leads, note: `${s.won} won · ${fmtMoney(s.value)}` }))} /> : <Empty />}
                </ChartCard>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard title="Team" subtitle={w("New leads per person, with deals won")}
                  table={{ head: ["Person", w("New leads"), "Won", "Revenue", "Open now"], rows: data.team.map((t) => [t.name, t.leads, t.won, fmtMoney(t.wonValue), t.open]) }}>
                  {data.team.length ? <HBars rows={data.team.map((t) => ({ label: t.name, value: t.leads, note: `${t.won} won · ${fmtMoney(t.wonValue)}` }))} /> : <Empty />}
                </ChartCard>
                <ChartCard title="Campaigns" subtitle={w("Top campaigns by new leads (UTM campaign)")}
                  table={{ head: ["Campaign", w("Leads"), "Won", "Revenue"], rows: data.campaigns.map((s) => [s.label, s.leads, s.won, fmtMoney(s.value)]) }}>
                  {data.campaigns.length ? <HBars rows={data.campaigns.map((s) => ({ label: s.label, value: s.leads, note: `${s.won} won` }))} /> : <Empty />}
                </ChartCard>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard title={w("When leads arrive")} subtitle={w("New leads by weekday and hour, your local time")}
                  table={{ head: ["Day", ...["12a", "3a", "6a", "9a", "12p", "3p", "6p", "9p"]], rows: data.heat.map((row, d) => [["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d], ...[0, 3, 6, 9, 12, 15, 18, 21].map((h) => row[h] + row[h + 1] + row[h + 2])]) }}>
                  {data.heat.flat().some(Boolean) ? <Heatmap grid={data.heat} /> : <Empty />}
                </ChartCard>
                <ChartCard title="WhatsApp" subtitle={`${fmtInt(data.whatsapp.inbound)} received · ${fmtInt(data.whatsapp.outbound)} sent · ${fmtInt(data.whatsapp.newConversations)} new chats · ${fmtInt(data.whatsapp.unread)} unread now (whole inbox)`}
                  table={{ head: ["Period", "Received", "Sent"], rows: data.whatsapp.series.map((s) => [s.label, s.inbound, s.outbound]) }}>
                  {data.whatsapp.inbound + data.whatsapp.outbound > 0
                    ? <LineChart height={190} data={data.whatsapp.series} series={[{ key: "inbound", label: "Received", color: "var(--s1)" }, { key: "outbound", label: "Sent", color: "var(--s2)" }]} />
                    : <Empty>No WhatsApp messages in this period.</Empty>}
                </ChartCard>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard title="Response time" subtitle={data.response.replied ? `Median first reply ${fmtMins(data.response.medianMinutes)} · ${data.response.within1h}% replied within an hour · ${fmtInt(data.response.waiting)} still waiting` : `${fmtInt(data.response.waiting)} new leads waiting for a first reply`}
                  table={{ head: ["Person", "Avg time to first reply", w("Leads replied")], rows: data.response.byOwner.map((o) => [o.name, fmtMins(o.avgMinutes), o.replied]) }}>
                  {data.response.byOwner.length ? <HBars rows={data.response.byOwner.map((o) => ({ label: o.name, value: o.avgMinutes, display: fmtMins(o.avgMinutes), note: `${o.replied} replied` }))} /> : <Empty>{w("Counts the first WhatsApp or email you send to each new lead.")}</Empty>}
                </ChartCard>
                <ChartCard title={w("Why leads are lost")} subtitle={w("Reasons recorded when a lead moves to a Lost stage")}
                  table={{ head: ["Reason", w("Leads")], rows: data.lostReasons.map((r) => [r.reason, r.count]) }}>
                  {data.lostReasons.length ? <HBars rows={data.lostReasons.map((r) => ({ label: r.reason, value: r.count }))} /> : <Empty>{w("No lost leads in this period.")}</Empty>}
                </ChartCard>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard title="Tasks" subtitle={`${fmtInt(data.tasks.doneInRange)} completed in this period`}
                  table={{ head: ["Open tasks", "Count"], rows: [["Overdue", data.tasks.overdue], ["Due today", data.tasks.dueToday], ["Upcoming", data.tasks.open - data.tasks.overdue - data.tasks.dueToday - data.tasks.noDate], ["No due date", data.tasks.noDate]] }}>
                  {data.tasks.open + data.tasks.doneInRange > 0 ? (
                    <HBars max={Math.max(1, data.tasks.open)} rows={[
                      { label: "Overdue", value: data.tasks.overdue, color: "var(--down)" },
                      { label: "Due today", value: data.tasks.dueToday },
                      { label: "Upcoming", value: data.tasks.open - data.tasks.overdue - data.tasks.dueToday - data.tasks.noDate },
                      { label: "No due date", value: data.tasks.noDate },
                    ]} />
                  ) : <Empty>No open tasks.</Empty>}
                </ChartCard>
                <ChartCard title="Break down by any field" subtitle={w("New leads grouped by the field you pick, including your custom fields")}
                  right={<div className="w-40"><Dropdown size="sm" aria-label="Group by" value={breakdown} onChange={setBreakdown} options={breakdownOptions} menuWidth="content" /></div>}
                  table={{ head: ["Value", w("Leads"), "Won", "Revenue"], rows: data.breakdown.rows.map((s) => [s.label, s.leads, s.won, fmtMoney(s.value)]) }}>
                  {data.breakdown.rows.length ? <HBars rows={data.breakdown.rows.map((s) => ({ label: s.label, value: s.leads, note: `${s.won} won` }))} /> : <Empty />}
                </ChartCard>
              </div>
            </div>
          )}
          {data && <LeadInsightsPanel />}
        </div>
      </main>
    </div>
  );
}

function fmtMins(m: number | null) {
  if (m === null) return "—";
  if (m < 1) return "under a minute";
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 1440) return `${(m / 60).toFixed(m < 600 ? 1 : 0)} h`;
  return `${(m / 1440).toFixed(1)} days`;
}

function Skeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-24 rounded-xl" />)}</div>
      <div className="grid gap-4 lg:grid-cols-5"><div className="skeleton h-72 rounded-xl lg:col-span-3" /><div className="skeleton h-72 rounded-xl lg:col-span-2" /></div>
    </div>
  );
}
