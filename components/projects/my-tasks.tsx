"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, todayISO, useMeta, type Stage, type Task } from "./shared";
import { TaskGroup } from "./overview";

export function MyTasks() {
  const sp = useSearchParams();
  const { meta } = useMeta();
  const [scope, setScope] = useState(sp.get("scope") === "all" ? "all" : "mine");
  const [who, setWho] = useState("");
  const [proj, setProj] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ tasks: Task[]; stages: Stage[] } | null>(null);
  const [today, setToday] = useState("");
  useEffect(() => { setToday(todayISO()); }, []);
  useEffect(() => { setScope(sp.get("scope") === "all" ? "all" : "mine"); }, [sp]);
  useEffect(() => {
    setData(null);
    api<{ tasks: Task[]; stages: Stage[] }>(`/api/projects/tasks${scope === "mine" ? "?mine=1" : ""}`).then((r) => setData(r.ok ? r.data : { tasks: [], stages: [] }));
  }, [scope]);

  const g = useMemo(() => {
    const text = q.trim().toLowerCase();
    const ts = (data?.tasks ?? []).filter((t) => scope === "mine" || !who || (who === "none" ? !t.assigneeId : t.assigneeId === who))
      .filter((t) => (!proj || t.projectId === proj) && (!text || `${t.title} ${t.projectName}`.toLowerCase().includes(text)))
      .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
    const week = new Date(Date.parse(today || "2000-01-01") + 7 * 864e5).toISOString().slice(0, 10);
    return {
      overdue: ts.filter((t) => t.dueDate && t.dueDate < today),
      today: ts.filter((t) => t.dueDate === today),
      week: ts.filter((t) => t.dueDate && t.dueDate > today && t.dueDate <= week),
      later: ts.filter((t) => t.dueDate && t.dueDate > week),
      none: ts.filter((t) => !t.dueDate),
      count: ts.length,
    };
  }, [data, scope, who, today, proj, q]);
  const projects = useMemo(() => [...new Map((data?.tasks ?? []).map((t) => [t.projectId, t.projectName])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [data]);

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-3xl mx-auto w-full p-4 md:p-8 space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto"><h1 className="text-2xl font-bold">{scope === "mine" ? "My tasks" : "Everyone's tasks"}</h1><p className="text-sm text-muted-foreground">Open tasks across all projects, by when they&apos;re due.</p></div>
          <div role="tablist" className="inline-flex rounded-lg border p-0.5">
            {([["mine", "Mine"], ["all", "Everyone"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={scope === k} onClick={() => setScope(k)} className={`px-3 py-1 rounded-md text-sm ${scope === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{l}</button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Search tasks" placeholder="Search tasks" className="flex-1 min-w-[160px] px-2.5 py-2 rounded-lg border bg-background text-sm" value={q} onChange={(e) => setQ(e.target.value)} />
          <select aria-label="Project" className="px-2.5 py-2 rounded-lg border bg-background text-sm max-w-[220px]" value={proj} onChange={(e) => setProj(e.target.value)}>
            <option value="">All projects</option>{projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          {scope === "all" && meta && (
            <select aria-label="Assigned to" className="px-2.5 py-2 rounded-lg border bg-background text-sm" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Anyone</option><option value="none">Nobody (unassigned)</option>
              {meta.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          )}
        </div>
        {!data || !today ? <div className="skeleton h-48 rounded-xl" /> : g.count === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No open tasks {scope === "mine" ? "assigned to you" : "here"}.</div>
        ) : (
          <div className="rounded-xl border bg-card p-4 md:p-5 space-y-5">
            <TaskGroup title="Overdue" tone="red" tasks={g.overdue} />
            <TaskGroup title="Today" tasks={g.today} />
            <TaskGroup title="Next 7 days" tasks={g.week} />
            <TaskGroup title="Later" tasks={g.later} />
            <TaskGroup title="No due date" tasks={g.none} />
          </div>
        )}
      </div>
    </div>
  );
}
