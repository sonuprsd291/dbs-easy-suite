"use client";

/** DBS Easy Projects: Retainers (client × service for a month) and Team workload. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { api, dueLabel, field, hours, Initials, LoadError, todayISO, type Service } from "./shared";

type Cell = { total: number; done: number; overdue: number; open: number; projectId: string };
type Row = { key: string; client: string; projects: { id: string; name: string }[]; cells: Record<string, Cell> };
type Grid = { month: string; services: Service[]; rows: Row[]; other: boolean };

const monthLabel = (m: string) => new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const thisMonth = () => todayISO().slice(0, 7);

function Page({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-[1200px] mx-auto w-full p-4 md:p-8 space-y-4">
        <Link href="/projects" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Projects</Link>
        <div><h1 className="text-2xl font-bold">{title}</h1><p className="text-sm text-muted-foreground">{sub}</p></div>
        {children}
      </div>
    </div>
  );
}

/** One cell: "4/6 done", red when something's overdue, green when all done. */
function CellView({ c, href }: { c: Cell | undefined; href: string }) {
  if (!c || !c.total) return <span className="text-muted-foreground/50" aria-label="No tasks">—</span>;
  const tone = c.overdue ? "bg-red-500/10 text-red-700 dark:text-red-300 ring-red-300" : c.done === c.total ? "bg-green-500/10 text-green-700 dark:text-green-300 ring-green-300" : "bg-muted text-foreground ring-border";
  return (
    <Link href={href} className={`inline-flex flex-col items-center rounded-lg px-2.5 py-1 ring-1 hover:opacity-80 ${tone}`}>
      <span className="text-sm font-semibold tabular-nums">{c.done}/{c.total}</span>
      <span className="text-[11px] whitespace-nowrap">{c.overdue ? `${c.overdue} overdue` : c.done === c.total ? "all done" : `${c.open} to do`}</span>
    </Link>
  );
}

/** Projects → Retainers: every client and service this month, so recurring work isn't missed. */
export function Retainers() {
  const [month, setMonth] = useState(thisMonth());
  const [g, setG] = useState<Grid | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    api<Grid>(`/api/projects/retainers?month=${month}`).then((r) => { if (r.ok) { setG(r.data); setErr(""); } else setErr(r.data.error ?? "Couldn't load"); });
  }, [month]);
  useEffect(() => { load(); }, [load]);
  const cols: Service[] = g ? [...g.services, ...(g.other ? [{ id: "other", name: "Other" }] : [])] : [];
  const href = (r: Row, svc: string) => `/projects/p/${r.cells[svc]?.projectId ?? r.projects[0].id}${svc !== "other" ? `?service=${svc}` : "?service=none"}`;
  return (
    <Page title="Retainers" sub="Each client's work for the month, by service: done out of planned, and what's overdue. Tap a cell to open the work.">
      <label className="text-sm inline-block"><span className="block text-xs text-muted-foreground mb-1">Month</span>
        <input type="month" className={field + " w-44"} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
      {err ? <LoadError text={err} onRetry={load} /> : !g ? <div className="skeleton h-48 rounded-xl" /> : !g.services.length ? (
        <p className="rounded-xl border bg-card p-4 text-sm">Add your services first (<Link className="text-indigo-600 hover:underline" href="/projects/settings">Project settings → Services</Link>), then tag tasks with them.</p>
      ) : !g.rows.length ? (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">No open client projects.</p>
      ) : (
        <div className="rounded-xl border bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Retainers for {monthLabel(month)}</caption>
            <thead><tr className="border-b text-left text-xs text-muted-foreground">
              <th scope="col" className="px-3 py-2 font-medium sticky left-0 bg-card">Client</th>
              {cols.map((s) => <th key={s.id} scope="col" className="px-3 py-2 font-medium text-center whitespace-nowrap">{s.name}</th>)}
            </tr></thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.key} className="border-b last:border-0">
                  <th scope="row" className="px-3 py-2 text-left font-medium sticky left-0 bg-card max-w-[36vw] sm:max-w-none">
                    <span className="block truncate">{r.client}</span>
                    <span className="block text-xs font-normal text-muted-foreground truncate">{r.projects.map((p) => p.name).join(", ")}</span>
                  </th>
                  {cols.map((s) => <td key={s.id} className="px-3 py-2 text-center"><CellView c={r.cells[s.id]} href={href(r, s.id)} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Counts tasks due in {monthLabel(month)} or finished in it, plus overdue ones carried over. Repeating tasks count once per occurrence.</p>
    </Page>
  );
}

type Load = { id: string; name: string; open: number; overdue: number; dueWeek: number; doneMonth: number; minutesMonth: number; overdueTasks: { id: string; title: string; projectId: string | null; dueDate: string }[] };

/** Projects → Team workload: who has how much, and who's behind. */
export function Workload() {
  const [d, setD] = useState<{ team: Load[]; all: boolean } | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { api<{ team: Load[]; all: boolean }>("/api/projects/workload").then((r) => (r.ok ? setD(r.data) : setErr(r.data.error ?? "Couldn't load"))); }, []);
  useEffect(() => { load(); }, [load]);
  const max = Math.max(1, ...(d?.team.map((m) => m.open) ?? [1]));
  return (
    <Page title="Team workload" sub="Open work per person, what's overdue and due this week, and what they finished this month.">
      {err ? <LoadError text={err} onRetry={() => { setErr(""); load(); }} /> : !d ? <div className="skeleton h-48 rounded-xl" /> : (
        <>
          {!d.all && <p className="text-xs text-muted-foreground">You see your own workload. Managers see the whole team.</p>}
          <ul className="grid gap-3 md:grid-cols-2">
            {d.team.map((m) => (
              <li key={m.id} className="rounded-xl border bg-card p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <Initials name={m.name} size={32} />
                  <p className="font-semibold mr-auto truncate">{m.name}</p>
                  {m.overdue > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-700 dark:text-red-300"><AlertTriangle className="w-3.5 h-3.5" />{m.overdue} overdue</span>}
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden" role="img" aria-label={`${m.open} open tasks`}>
                  <div className={`h-full rounded-full ${m.overdue ? "bg-red-500" : "bg-indigo-500"}`} style={{ width: `${Math.round((m.open / max) * 100)}%` }} />
                </div>
                <dl className="grid grid-cols-4 gap-2 text-center">
                  {[["Open", m.open], ["Due 7 days", m.dueWeek], ["Done this month", m.doneMonth], ["Hours this month", hours(m.minutesMonth)]].map(([k, v]) => (
                    <div key={k as string}><dt className="text-[11px] text-muted-foreground leading-tight">{k}</dt><dd className="text-base font-semibold tabular-nums">{v}</dd></div>
                  ))}
                </dl>
                {m.overdueTasks.length > 0 && (
                  <ul className="space-y-1 border-t pt-2">
                    {m.overdueTasks.map((t) => (
                      <li key={t.id} className="flex items-center gap-2 text-sm">
                        <Link className="truncate mr-auto hover:underline" href={t.projectId ? `/projects/p/${t.projectId}?task=${t.id}` : `/projects/tasks?task=${t.id}`}>{t.title}</Link>
                        <span className="text-xs text-red-600 whitespace-nowrap">{dueLabel(t.dueDate)}</span>
                      </li>
                    ))}
                    {m.overdue > m.overdueTasks.length && <li className="text-xs text-muted-foreground">and {m.overdue - m.overdueTasks.length} more</li>}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}
