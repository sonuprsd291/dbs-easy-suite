"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Shell } from "@/components/invoices/shared";
import type { TeamPerformanceReport } from "@/lib/team-performance";

const PERIODS = [7, 30, 90] as const;
type Period = (typeof PERIODS)[number];
type Row = TeamPerformanceReport["rows"][number];
type Measure = Exclude<keyof Row, "id" | "name" | "active">;
type Column = { label: string; render: (row: Row) => ReactNode; measure?: Measure };

const count = new Intl.NumberFormat("en-IN");
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 });
const bookedDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateLabel = (date: string) => bookedDate.format(new Date(date));
const trackingDate = (date: string, timeZone: string) =>
  new Date(date).toLocaleDateString("en-IN", { timeZone, day: "numeric", month: "short", year: "numeric" });
const snapshotOnly = new Set<Measure>(["untouched", "overdueFollowUps", "overdueTasks", "idle"]);
const field = (label: string, key: Exclude<Measure, "averageReplyMinutes" | "winRate" | "wonValue">): Column => ({
  label, measure: snapshotOnly.has(key) ? undefined : key,
  render: (row) => row.id === null && !snapshotOnly.has(key) ? "—" : count.format(row[key]),
});

function replyTime(minutes: number | null) {
  if (minutes === null) return "—";
  if (minutes < 1) return "<1 min";
  const whole = Math.round(minutes);
  if (whole < 60) return `${whole} min`;
  if (whole < 1440) return `${Math.floor(whole / 60)} h ${whole % 60} min`;
  return `${Math.floor(whole / 1440)} d ${Math.floor(whole / 60) % 24} h`;
}

const speed = [
  { label: "Avg. reply time", measure: "averageReplyMinutes" as const, render: (row: Row) => replyTime(row.averageReplyMinutes) },
  field("Timed replies", "timedReplies"),
  field("Untouched open leads", "untouched"),
];
const followUp = [
  field("Overdue follow-ups", "overdueFollowUps"), field("Overdue tasks", "overdueTasks"), field("Idle open leads", "idle"),
];
const activity = [
  field("Replies sent", "replies"), field("Notes logged", "notes"), field("Stage moves", "stageMoves"),
  field("Tasks completed", "completedTasks"), field("Days active", "activeDays"),
];
const results = [
  field("Leads received", "assigned"), field("Won", "won"), field("Lost", "lost"),
  { label: "Win rate", measure: "winRate" as const, render: (row: Row) => row.winRate === null ? "—" : percent.format(row.winRate) },
  { label: "Won lead value", measure: "wonValue" as const, render: (row: Row) => money.format(row.wonValue) },
];

function formatChange(current: number, previous: number, measure?: Measure) {
  let delta = current - previous;
  if (measure === "winRate") {
    delta = Math.round(delta * 1000) / 10;
    return delta === 0 ? "No change" : `${delta > 0 ? "+" : "−"}${Math.abs(delta)} pp`;
  }
  if (delta === 0) return "No change";
  if (measure === "averageReplyMinutes" && Math.abs(delta) < 1) return "Under 1 min change";
  const amount = measure === "averageReplyMinutes" ? replyTime(Math.abs(delta))
    : measure === "wonValue" ? money.format(Math.abs(delta)) : count.format(Math.abs(delta));
  return `${delta > 0 ? "+" : "−"}${amount}`;
}

function MetricTable({ title, description, rows, columns, previous }: {
  title: string; description: string; rows: Row[]; columns: Column[]; previous?: Map<string | null, Row>;
}) {
  return (
    <section className="rounded-xl border bg-card">
      <div className="space-y-1 px-4 py-4 md:px-5">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="overflow-x-auto border-t" tabIndex={0} role="region" aria-label={title}>
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 text-left font-medium md:px-5">Team member</th>
              {columns.map((c) => <th key={c.label} scope="col" className="whitespace-nowrap px-4 py-3 text-right font-medium">{c.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row) => (
              <tr key={row.id ?? "unassigned"}>
                <th scope="row" className="px-4 py-3 text-left font-medium md:px-5">
                  {row.name}{!row.active && <span className="ml-2 text-xs font-normal text-muted-foreground">Inactive</span>}
                </th>
                {columns.map((c) => {
                  const past = previous?.get(row.id);
                  const prior = c.measure && past ? past[c.measure] : null;
                  const current = c.measure ? row[c.measure] : null;
                  return (
                    <td key={c.label} className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {c.render(row)}
                      {prior !== null && current !== null && <span className="block text-xs text-muted-foreground">{formatChange(current, prior, c.measure)}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={columns.length + 1} className="px-4 py-4 text-muted-foreground">No team members to show.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BacklogSummary({ rows, baseline }: { rows: Row[]; baseline: TeamPerformanceReport["backlogBaseline"] }) {
  const measures = [
    { label: "Overdue follow-ups", value: rows.reduce((sum, row) => sum + row.overdueFollowUps, 0), prior: baseline?.counts.overdue },
    { label: "Idle open leads", value: rows.reduce((sum, row) => sum + row.idle, 0), prior: baseline?.counts.idle },
    { label: "Untouched open leads", value: rows.reduce((sum, row) => sum + row.untouched, 0), prior: baseline?.counts.untouched },
  ];
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Current pipeline backlog</h2>
        <p className="text-xs text-muted-foreground">{baseline ? `Compared with ${dateLabel(baseline.day)}` : "A comparison appears once a previous day has been recorded."}</p>
      </div>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {measures.map(({ label, value, prior }) => (
          <div key={label} className="rounded-xl border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="mt-1 flex flex-wrap items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-semibold">{count.format(value)}</span>
              {prior !== undefined && <span className="text-xs text-muted-foreground">{formatChange(value, prior)}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function TeamPerformance() {
  const [period, setPeriod] = useState<Period>(30);
  const [report, setReport] = useState<TeamPerformanceReport | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/dashboard/team-performance?days=${period}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load team performance.");
        if (!controller.signal.aborted) setReport(data);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load team performance.");
      });
    return () => controller.abort();
  }, [period, retry]);

  function changePeriod(next: Period) {
    if (next === period) return;
    setReport(null);
    setError("");
    setPeriod(next);
  }

  const rows = report?.rows ?? [];
  const previous = report ? new Map(report.previous.rows.map((row) => [row.id, row])) : undefined;
  const resultsComparable = report?.trackingStartedAt
    ? new Date(report.trackingStartedAt).toLocaleDateString("en-CA", { timeZone: report.tz }) < report.previous.firstDay
    : false;
  const backlogRows = report && (report.unassigned.untouched || report.unassigned.overdueFollowUps || report.unassigned.overdueTasks || report.unassigned.idle)
    ? [...rows, report.unassigned] : rows;

  return (
    <Shell>
      <main className="page min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Team performance</h1>
              <p className="text-sm text-muted-foreground">Manual CRM work and the team’s current follow-up backlog.</p>
            </div>
            <div className="inline-flex rounded-lg border bg-card p-0.5 text-sm" role="group" aria-label="Reporting period">
              {PERIODS.map((days) => <button key={days} type="button" aria-pressed={period === days} onClick={() => changePeriod(days)}
                className={`rounded-md px-3 py-1.5 ${period === days ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted"}`}>{days} days</button>)}
            </div>
          </header>
          {error && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm">
              <p>{error}</p>
              <button type="button" className="rounded-md border px-3 py-1.5 hover:bg-muted" onClick={() => { setError(""); setRetry((n) => n + 1); }}>Try again</button>
            </div>
          )}
          {!report && !error && <p role="status" className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Loading team performance…</p>}
          {report && (
            <>
              <div className="text-sm text-muted-foreground">
                <p>{dateLabel(report.firstDay)} – {dateLabel(report.today)} · {report.tz}</p>
                <p>Changes below each period metric compare with {dateLabel(report.previous.firstDay)} – {dateLabel(report.previous.today)}.</p>
              </div>
              <BacklogSummary rows={backlogRows} baseline={report.backlogBaseline} />
              <MetricTable title="Speed" description="Measures how long customers wait for a teammate’s WhatsApp reply throughout each conversation. Automated replies don’t stop the clock." rows={backlogRows} columns={speed} previous={previous} />
              <MetricTable title="Follow-up discipline" description={`Current overdue follow-ups and manually created tasks. Leads are idle after ${report.idleDays} days without a recorded human touch.`} rows={backlogRows} columns={followUp} />
              <MetricTable title="Activity" description="Replies, notes, stage moves and task completions are credited to the person who performed them." rows={rows} columns={activity} previous={previous} />
              <MetricTable title="Results" description={`Manually assigned leads are credited to the recipient. Wins and losses use the last manual outcome for each lead in the period. Won value uses the lead amount at closing.${report.trackingStartedAt ? ` Tracking began ${trackingDate(report.trackingStartedAt, report.tz)}.` : ""}`} rows={rows} columns={results} previous={resultsComparable ? previous : undefined} />
            </>
          )}
        </div>
      </main>
    </Shell>
  );
}
