"use client";

import { PhoneHero } from "@/components/mobile/ui";
import { EmptyState, StatCard } from "@/components/ui/stat-card";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Bell, CalendarClock, CheckCircle2, ClipboardList, Clock, FolderKanban, Plus, Repeat } from "lucide-react";
import { ActivityList, repeatLabel, repeatPhrase, remindLabel, taskHref, api, btnGhost, billingLine, btnPrimary, type Activity, dueLabel, hours, Initials, PRIORITY, Progress, StatusPill, type ProjectSummary, type Task } from "./shared";

type Overview = {
  activeProjects: number; retainers: number; activity: Activity[]; myOverdue: Task[]; myToday: Task[]; myUpcoming: Task[];
  teamOverdue: number; minutesWeek: number; projects: ProjectSummary[]; doneStages: string[];
};

export function ProjectsOverview() {
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  const load = () => api<Overview>("/api/projects/overview").then((r) => (r.ok ? setO(r.data) : setErr(r.data.error ?? "Couldn't load")));
  useEffect(() => { load(); }, []);
  const done = async (t: Task) => {
    if (!o?.doneStages[0]) return;
    await api(`/api/projects/tasks/${t.id}`, { method: "PATCH", body: JSON.stringify({ stage: o.doneStages[0] }) });
    load();
  };

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto w-full p-4 md:p-8 space-y-6">
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            <h1 className="text-2xl font-bold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Projects</h1>
            <p className="text-sm text-muted-foreground">Your clients&apos; work, who&apos;s doing what, and what&apos;s due.</p>
          </div>
          <div className="flex gap-2">
            <Link href="/projects/reports" className={btnGhost}><ClipboardList className="w-4 h-4" /> Client reports</Link>
            <Link href="/projects/tasks?new=1" data-phone-hide className={btnGhost}><Plus className="w-4 h-4" /> New task</Link>
            <Link href="/projects/all?new=1" data-phone-hide className={btnPrimary}><Plus className="w-4 h-4" /> New project</Link>
          </div>
        </div>
        {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
        {!o ? <div className="skeleton h-64 rounded-xl" /> : (
          <>
            <PhoneHero label="Active projects" value={o.activeProjects} note={o.retainers ? `${o.retainers} retainers` : undefined}
              tiles={[{ label: "Overdue tasks", value: o.teamOverdue, tone: o.teamOverdue ? "red" : "green", href: "/projects/tasks?scope=all" }, { label: "Your time, 7 days", value: hours(o.minutesWeek) }, { label: "All projects", value: "Open", href: "/projects/all" }]} />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 max-md:hidden">
              <StatCard icon={FolderKanban} tone="blue" label="Active projects" value={String(o.activeProjects)} href="/projects/all" />
              <StatCard icon={Repeat} tone="violet" label="Ongoing retainers" value={String(o.retainers)} href="/projects/all?billing=retainer" />
              <StatCard icon={AlertTriangle} tone={o.teamOverdue ? "red" : "green"} label="Overdue tasks" value={String(o.teamOverdue)} valueClass={o.teamOverdue ? "text-red-600 dark:text-red-400" : ""} href="/projects/tasks?scope=all" />
              <StatCard icon={Clock} tone="amber" label="Your time, last 7 days" value={hours(o.minutesWeek)} />
            </div>

            <div className="grid lg:grid-cols-[1fr_1.4fr] gap-5 items-start">
              <div className="space-y-5">
              <section className="rounded-xl border bg-card p-4 md:p-5 space-y-4">
                <div className="flex items-center"><h2 className="font-semibold mr-auto">Your tasks</h2><Link href="/projects/tasks" className="text-sm text-indigo-600 hover:underline">All my tasks</Link></div>
                <TaskGroup title="Overdue" tone="red" tasks={o.myOverdue} onDone={done} limit={5} />
                <TaskGroup title="Today" tasks={o.myToday} onDone={done} limit={5} />
                <TaskGroup title="Coming up" tasks={o.myUpcoming} onDone={done} limit={5} />
                {!o.myOverdue.length && !o.myToday.length && !o.myUpcoming.length && (
                  <EmptyState icon={CheckCircle2} title="You're all caught up" text="Nothing with a due date is assigned to you." />
                )}
              </section>
              <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
                <h2 className="font-semibold">Recent updates</h2>
                <ActivityList items={o.activity} showTask showProject empty="Changes to tasks and projects will show here." />
              </section>
              </div>

              <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
                <div className="flex items-center"><h2 className="font-semibold mr-auto">Open projects</h2><Link href="/projects/all" className="text-sm text-indigo-600 hover:underline">See all</Link></div>
                {o.projects.length === 0 ? (
                  <EmptyState icon={FolderKanban} title="No projects yet" text="Start one for a client: a website, a monthly retainer, anything.">
                    <Link href="/projects/all?new=1" className={btnPrimary}><Plus className="w-4 h-4" /> New project</Link>
                  </EmptyState>
                ) : (
                  <ul className="divide-y">
                    {o.projects.map((p) => (
                      <li key={p.id}>
                        <Link href={`/projects/p/${p.id}`} className="flex gap-3 py-3 hover:bg-muted/40 -mx-2 px-2 rounded-lg">
                          <span className="w-1 rounded-full shrink-0" style={{ background: p.color }} />
                          <span className="min-w-0 flex-1 space-y-1.5">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="font-medium truncate">{p.name}</span><StatusPill status={p.status} />
                              {p.overdueCount > 0 && <span className="text-xs text-red-600">{p.overdueCount} overdue</span>}
                            </span>
                            <span className="block text-xs text-muted-foreground truncate">{[p.clientName, billingLine(p)].filter(Boolean).join(" · ")}</span>
                            <Progress done={p.doneCount} total={p.taskCount} color={p.color} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function TaskGroup({ title, tasks, tone, onDone, limit }: { title: string; tasks: Task[]; tone?: "red"; onDone?: (t: Task) => void; limit?: number }) {
  const [all, setAll] = useState(false);
  if (!tasks.length) return null;
  const shown = limit && !all ? tasks.slice(0, limit) : tasks;
  return (
    <div className="space-y-1">
      <h3 className={`text-xs font-medium uppercase tracking-wide ${tone === "red" ? "text-red-600" : "text-muted-foreground"}`}>{title} · {tasks.length}</h3>
      <ul>{shown.map((t) => <TaskLine key={t.id} t={t} overdue={tone === "red"} onDone={onDone} />)}</ul>
      {shown.length < tasks.length && <button type="button" onClick={() => setAll(true)} className="w-full py-2 text-sm font-semibold text-indigo-600 dark:text-indigo-400">Show all {tasks.length}</button>}
    </div>
  );
}

/** One task in a list. With `onDone`, a tick-box marks it done right here (repeating tasks then add their next one). */
export function TaskLine({ t, overdue, showProject = true, onDone }: { t: Task; overdue?: boolean; showProject?: boolean; onDone?: (t: Task) => void }) {
  return (
    <li className="flex items-center gap-1">
      {onDone && <input type="checkbox" className="w-4 h-4 shrink-0" aria-label={`Mark “${t.title}” done`} onChange={() => onDone(t)} />}
      <Link href={taskHref(t)} className="flex flex-1 min-w-0 items-center gap-2.5 py-2 -mx-1 px-2 rounded-lg hover:bg-muted/50">
        <span className={`w-2 h-2 rounded-full shrink-0 ${PRIORITY[t.priority].dot}`} title={`${PRIORITY[t.priority].label} priority`} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm truncate">{t.title}</span>
          {showProject && <span className="block text-xs text-muted-foreground truncate">{t.projectName ?? "No project"}{t.repeat !== "none" ? ` · ${repeatPhrase(t.repeat)}` : ""}</span>}
        </span>
        {t.remindAt && <span className="flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground" title={`Reminder: ${remindLabel(t.remindAt)}`}><Bell className="w-3.5 h-3.5" /><span className="hidden sm:inline">{remindLabel(t.remindAt)}</span></span>}
        {t.dueDate && <span className={`flex items-center gap-1 text-xs whitespace-nowrap ${overdue ? "text-red-600" : "text-muted-foreground"}`}><CalendarClock className="w-3.5 h-3.5" />{dueLabel(t.dueDate)}</span>}
        <Initials name={t.assigneeName} size={22} />
      </Link>
    </li>
  );
}
