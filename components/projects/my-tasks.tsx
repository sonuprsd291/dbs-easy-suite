"use client";

import { EmptyState } from "@/components/ui/stat-card";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ListChecks, Plus, Search, X } from "lucide-react";
import { api, btnGhost, LoadError, btnPrimary, field, fmtDate, PRIORITY, RepeatPicker, repeatLabel, repeatPhrase, Toast, todayISO, useConfirm, useMeta, type Priority, type Repeat, type Stage, type Task } from "./shared";
import { TaskGroup } from "./overview";
import { Reminder, TaskDrawer } from "./project-page";
import { SelectField } from "@/components/ui/select-field";

type Msg = { ok: boolean; text: string } | null;

/** All open tasks by due date (mine or everyone's), with tasks that belong to no project. */
export function MyTasks() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { meta } = useMeta();
  const [scope, setScope] = useState(sp.get("scope") === "all" ? "all" : "mine");
  const [who, setWho] = useState("");
  const [proj, setProj] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ tasks: Task[]; stages: Stage[] } | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [today, setToday] = useState("");
  const [adding, setAdding] = useState(sp.get("new") === "1");
  const [msg, setMsg] = useState<Msg>(null);
  const [open, setOpen] = useState<Task | null>(null);
  const { confirm, dialog } = useConfirm();
  const openId = sp.get("task");

  useEffect(() => { setToday(todayISO()); }, []);
  useEffect(() => { setScope(sp.get("scope") === "all" ? "all" : "mine"); if (sp.get("new") === "1") setAdding(true); }, [sp]);
  const load = useCallback(() => {
    api<{ tasks: Task[]; stages: Stage[] }>(`/api/projects/tasks${scope === "mine" ? "?mine=1" : ""}`).then((r) => {
      setData(r.ok ? r.data : { tasks: [], stages: [] });
      setLoadErr(r.ok ? "" : r.data.error ?? "Couldn't load tasks");
    });
  }, [scope]);
  useEffect(() => { setData(null); load(); }, [load]);

  // ?task= opens the task here (tasks on their own live on this page)
  useEffect(() => {
    if (!openId) { setOpen(null); return; }
    const inList = data?.tasks.find((t) => t.id === openId);
    if (inList) { setOpen(inList); return; }
    api<{ task: Task }>(`/api/projects/tasks/${openId}`).then((r) => setOpen(r.ok ? r.data.task : null));
  }, [openId, data]);
  const setOpenId = (id: string | null) => router.replace(id ? `${pathname}?task=${id}` : pathname, { scroll: false });

  const patch = useCallback(async (id: string, v: Partial<Task>) => {
    setOpen((t) => (t && t.id === id ? { ...t, ...v } : t));
    setData((d) => d && { ...d, tasks: d.tasks.map((t) => (t.id === id ? { ...t, ...v } : t)) });
    const r = await api<{ task: Task; next: Task | null }>(`/api/projects/tasks/${id}`, { method: "PATCH", body: JSON.stringify(v) });
    if (!r.ok) {
      setMsg({ ok: false, text: r.data.error ?? "Couldn't save the task" }); load();
      // Put the open task back as it is on the server
      const back = await api<{ task: Task }>(`/api/projects/tasks/${id}`);
      if (back.ok) setOpen((t) => (t && t.id === id ? back.data.task : t));
      return;
    }
    setOpen((t) => (t && t.id === id ? r.data.task : t));
    if (r.data.next) setMsg({ ok: true, text: `Repeats: next one added for ${fmtDate(r.data.next.dueDate)}` });
    load();
  }, [load]);

  const markDone = (t: Task) => {
    const doneStage = data?.stages.find((s) => s.done)?.id;
    if (!doneStage) return;
    setData((d) => d && { ...d, tasks: d.tasks.filter((x) => x.id !== t.id) });
    void patch(t.id, { stage: doneStage });
    if (t.repeat === "none") setMsg({ ok: true, text: `Done: ${t.title}` });
  };
  const g = useMemo(() => {
    const text = q.trim().toLowerCase();
    const ts = (data?.tasks ?? []).filter((t) => scope === "mine" || !who || (who === "none" ? !t.assigneeId : t.assigneeId === who))
      .filter((t) => (!proj || (proj === "none" ? !t.projectId : t.projectId === proj)) && (!text || `${t.title} ${t.projectName ?? ""}`.toLowerCase().includes(text)))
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
  const projects = useMemo(() => [...new Map((data?.tasks ?? []).filter((t) => t.projectId).map((t) => [t.projectId!, t.projectName ?? ""])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [data]);
  const sel = "px-2.5 py-2 rounded-lg border bg-background text-sm";

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-3xl mx-auto w-full p-4 md:p-8 space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto"><h1 className="text-2xl font-bold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">{scope === "mine" ? "My tasks" : "Everyone's tasks"}</h1><p className="text-sm text-muted-foreground">Open tasks, in projects and on their own, by when they&apos;re due.</p></div>
          <div role="tablist" className="inline-flex rounded-lg border p-0.5">
            {([["mine", "Mine"], ["all", "Everyone"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={scope === k} onClick={() => setScope(k)} className={`px-3 py-1 rounded-md text-sm ${scope === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{l}</button>
            ))}
          </div>
          <button data-phone-action="New task" className={btnPrimary} onClick={() => setAdding((a) => !a)}>{adding ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {adding ? "Close" : "New task"}</button>
        </div>

        {adding && meta && <NewTask meta={meta} onCancel={() => setAdding(false)} onDone={(t) => { setMsg({ ok: true, text: `Task added${t.repeat !== "none" ? `, ${repeatPhrase(t.repeat)}` : ""}` }); load(); }} setMsg={setMsg} />}

        <div className="flex flex-wrap gap-2">
          <label className="relative flex-1 min-w-[160px]"><span className="sr-only">Search tasks</span>
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input type="search" aria-label="Search tasks" placeholder="Search tasks" className={sel + " search-input pl-9 w-full"} value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <SelectField aria-label="Project" className={sel + " max-w-[220px]"} value={proj} onChange={(e) => setProj(e.target.value)}>
            <option value="">All tasks</option><option value="none">No project</option>
            {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </SelectField>
          {scope === "all" && meta && (
            <SelectField aria-label="Assigned to" className={sel} value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Anyone</option><option value="none">Nobody (unassigned)</option>
              {meta.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </SelectField>
          )}
        </div>
        {loadErr ? <LoadError text={loadErr} onRetry={load} /> : !data || !today ? <div className="skeleton h-48 rounded-xl" /> : g.count === 0 ? (
          <div className="rounded-2xl border bg-card"><EmptyState icon={ListChecks} title="Nothing to do" text={scope === "mine" ? "No open tasks are assigned to you." : "No open tasks here."} /></div>
        ) : (
          <div className="rounded-xl border bg-card p-4 md:p-5 space-y-5">
            <TaskGroup title="Overdue" tone="red" tasks={g.overdue} onDone={markDone} />
            <TaskGroup title="Today" tasks={g.today} onDone={markDone} />
            <TaskGroup title="Next 7 days" tasks={g.week} onDone={markDone} />
            <TaskGroup title="Later" tasks={g.later} onDone={markDone} />
            <TaskGroup title="No due date" tasks={g.none} onDone={markDone} />
          </div>
        )}
      </div>

      {open && meta && data && (
        <TaskDrawer key={open.id} task={open} stages={data.stages} meta={meta} canManage={meta.me.manager || open.createdBy === meta.me.id}
          onClose={() => setOpenId(null)} onPatch={patch} onTimeLogged={load} setMsg={setMsg} confirm={confirm}
          onDeleted={() => { setOpenId(null); load(); setMsg({ ok: true, text: "Task deleted" }); }}
          onComments={(n) => setOpen((t) => t && { ...t, commentCount: n })} />
      )}
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}

function NewTask({ meta, onDone, onCancel, setMsg }: { meta: NonNullable<ReturnType<typeof useMeta>["meta"]>; onDone: (t: Task) => void; onCancel: () => void; setMsg: (m: Msg) => void }) {
  const [f, setF] = useState({ title: "", projectId: "", assigneeId: meta.me.id, dueDate: "", repeat: "none" as Repeat, priority: "normal" as Priority, description: "", remindAt: null as string | null });
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ projects: { id: string; name: string }[] }>("/api/projects?status=open").then((r) => r.ok && setProjects(r.data.projects)); }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (f.repeat !== "none" && !f.dueDate) { setMsg({ ok: false, text: "A repeating task needs a first due date" }); return; }
    setBusy(true);
    const r = await api<Task>("/api/projects/tasks", { method: "POST", body: JSON.stringify({ ...f, projectId: f.projectId || null, assigneeId: f.assigneeId || null, dueDate: f.dueDate || null, description: f.description || null }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't add the task" }); return; }
    setF((v) => ({ ...v, title: "", description: "", remindAt: null }));
    onDone(r.data);
  }
  const L = (label: string, child: React.ReactNode, wide = false) => <label className={`space-y-1 ${wide ? "sm:col-span-2" : ""}`}><span className="block text-xs font-medium text-muted-foreground">{label}</span>{child}</label>;
  return (
    <form onSubmit={submit} className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
      <h2 className="font-semibold">New task</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {L("What needs doing", <input className={field} required autoFocus placeholder="e.g. Post on Instagram" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />, true)}
        {L("Repeat", <RepeatPicker className={field} value={f.repeat} onChange={(r) => setF({ ...f, repeat: r })} />)}
        {L(f.repeat === "none" ? "Due" : "First due", <input className={field} type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />)}
        {L("Assigned to", <SelectField className={field} value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}><option value="">Nobody</option>{meta.team.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === meta.me.id ? " (me)" : ""}</option>)}</SelectField>)}
        {L("Project (optional)", <SelectField className={field} value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}><option value="">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField>)}
        {L("Priority", <SelectField className={field} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Priority })}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</SelectField>)}
        <div className="sm:col-span-2 grid"><Reminder value={f.remindAt} onChange={(v) => setF({ ...f, remindAt: v })} /></div>
        {L("Notes (optional)", <textarea className={field} rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />, true)}
      </div>
      {f.repeat !== "none" && <p className="text-xs text-muted-foreground">Each time it&apos;s marked done, the next one is added: {repeatPhrase(f.repeat)}.</p>}
      <div className="flex gap-2"><button disabled={busy} className={btnPrimary}>{busy ? "Adding…" : "Add task"}</button><button type="button" className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
