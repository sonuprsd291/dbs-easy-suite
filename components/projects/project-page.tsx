"use client";

import Link from "next/link";
import { ShareInChat } from "@/components/team-chat/share-in-chat";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft, Bell, CalendarClock, CheckCircle2, CheckSquare, ClipboardList, Clock, EyeOff, FileText, History, LayoutGrid, List, MessageSquare, MoreHorizontal, Plus, Repeat, Search, Trash2, X,
} from "lucide-react";
import {
  ActivityList, api, billingLine, LoadError, btnGhost, btnPrimary, dueLabel, field, fmtDate, hours, Initials, isOverdue, Linkify, Portal, PRIORITY, Progress,
  RepeatPicker, remindLabel, StatusPill, Toast, todayISO, useConfirm, useMeta, type Activity, type Meta, type Priority, type Project, type Service, type Stage, type Task, ServiceChip,
} from "./shared";
import { ProjectForm } from "./projects-list";
import { ReportView } from "./client-report";
import { SelectField } from "@/components/ui/select-field";

type Client = { id: string | null; name: string; company: string | null; phone: string | null; email: string | null } | null;
type TimeLog = { id: string; taskId: string | null; userId: string | null; userName: string | null; taskTitle: string | null; minutes: number; date: string; note: string | null };
type Data = { project: Project; client: Client; tasks: Task[]; time: TimeLog[]; stages: Stage[]; canManage: boolean; canInvoice: boolean; activity: Activity[] };
type Msg = { ok: boolean; text: string } | null;
type Rights = { edit: boolean; reassign: boolean; manage: boolean };
type Tab = "board" | "list" | "time" | "report" | "activity" | "details";
type Filter = { q: string; who: string; priority: string; due: string; service: string };
const NO_FILTER: Filter = { q: "", who: "", priority: "", due: "", service: "" };

/** "1.5", "1:30", "90m", "2h" → minutes */
export function parseDuration(s: string): number {
  const t = s.trim().toLowerCase();
  if (!t) return 0;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(\d+):(\d{1,2})$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*m(in)?s?$/))) return Math.round(Number(m[1]));
  if ((m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m)?$/)) && (m[1] || m[2])) return Math.round(Number(m[1] || 0) * 60 + Number(m[2] || 0));
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 60) : NaN;
}

export function ProjectPage({ id }: { id: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { meta, failed: metaFailed, refresh: refreshMeta } = useMeta();
  const [data, setData] = useState<Data | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<Tab>("board");
  const [msg, setMsg] = useState<Msg>(null);
  const [menu, setMenu] = useState(false);
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const { confirm, dialog } = useConfirm();
  const openTask = sp.get("task");

  const load = useCallback(async () => {
    const r = await api<Data>(`/api/projects/${id}`);
    if (r.ok) setData(r.data); else setMissing(true);
  }, [id]);
  useEffect(() => { setData(null); setMissing(false); setFilter({ ...NO_FILTER, service: sp.get("service") ?? "" }); load(); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps -- ?service= only when the project opens

  const setOpenTask = (taskId: string | null) => router.replace(taskId ? `${pathname}?task=${taskId}` : pathname, { scroll: false });

  const doneIds = useMemo(() => new Set((data?.stages ?? []).filter((s) => s.done).map((s) => s.id)), [data?.stages]);

  /** Change a task locally first, then save. Repeating tasks come back with their next copy. */
  const patchTask = useCallback(async (taskId: string, v: Partial<Task>) => {
    setData((d) => d && { ...d, tasks: d.tasks.map((t) => (t.id === taskId ? { ...t, ...v } : t)) });
    const r = await api<{ task: Task; next: Task | null }>(`/api/projects/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify(v) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save the task" }); load(); return; }
    // Moved to another project (or out of projects): it leaves this board
    const moved = r.data.task.projectId !== id;
    setData((d) => d && { ...d, tasks: [...d.tasks.map((t) => (t.id === taskId ? r.data.task : t)), ...(r.data.next ? [r.data.next] : [])].filter((t) => t.projectId === id) });
    if (moved) { setMsg({ ok: true, text: r.data.task.projectName ? `Moved to ${r.data.task.projectName}` : "Moved to Tasks (no project)" }); router.replace(pathname, { scroll: false }); }
    else if (r.data.next) setMsg({ ok: true, text: `Repeats: next one added for ${fmtDate(r.data.next.dueDate)}` });
  }, [load, id, router, pathname]);

  const addTask = useCallback(async (v: Partial<Task>) => {
    const r = await api<Task>(`/api/projects/${id}/tasks`, { method: "POST", body: JSON.stringify(v) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't add the task" }); return false; }
    setData((d) => d && { ...d, tasks: [...d.tasks, r.data] });
    return true;
  }, [id]);

  // Quick add while filtered to a service: the new task gets that service
  const addInView = useCallback((v: Partial<Task>) => addTask(filter.service && filter.service !== "none" ? { ...v, service: filter.service } : v), [addTask, filter.service]);
  const shown = useMemo(() => {
    if (!data || !meta) return [];
    const t0 = todayISO(), week = new Date(Date.now() + 7 * 864e5);
    const wk = `${week.getFullYear()}-${String(week.getMonth() + 1).padStart(2, "0")}-${String(week.getDate()).padStart(2, "0")}`;
    const q = filter.q.trim().toLowerCase();
    return data.tasks.filter((t) => {
      if (q && !`${t.title} ${t.description ?? ""}`.toLowerCase().includes(q)) return false;
      if (filter.who === "me" && t.assigneeId !== meta.me.id) return false;
      if (filter.who === "none" && t.assigneeId) return false;
      if (filter.who && !["me", "none"].includes(filter.who) && t.assigneeId !== filter.who) return false;
      if (filter.priority && t.priority !== filter.priority) return false;
      if (filter.service && (filter.service === "none" ? !!t.service && meta.services.some((s) => s.id === t.service) : t.service !== filter.service)) return false;
      const open = !doneIds.has(t.stage);
      if (filter.due === "overdue" && !(open && t.dueDate && t.dueDate < t0)) return false;
      if (filter.due === "week" && !(t.dueDate && t.dueDate >= t0 && t.dueDate <= wk)) return false;
      if (filter.due === "none" && t.dueDate) return false;
      return true;
    });
  }, [data, meta, filter, doneIds]);

  if (missing) return <div className="page flex-1 p-8 text-sm text-muted-foreground space-y-2"><p>This project doesn&apos;t exist or isn&apos;t shared with you.</p><Link className="text-indigo-600 hover:underline" href="/projects/all">All projects</Link></div>;
  if (metaFailed) return <div className="page flex-1 p-4 md:p-8"><LoadError onRetry={refreshMeta} /></div>;
  if (!data || !meta) return <div className="page flex-1 p-4 md:p-8"><div className="skeleton h-96 rounded-xl" /></div>;

  const { project: p, tasks, stages, canManage } = data;
  const done = tasks.filter((t) => doneIds.has(t.stage)).length;
  const task = openTask ? tasks.find((t) => t.id === openTask) ?? null : null;
  const finished = p.status === "completed";
  const allDone = tasks.length > 0 && done === tasks.length;
  // One-time projects are invoiced once they're completed; the price is filled in by hand in Invoicing
  const invoiceable = data.canInvoice && p.billingType === "fixed" && finished && !p.invoiceId;
  const filtered = shown.length !== tasks.length;

  async function setStatus(status: Project["status"]) {
    const r = await api<Project>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't update the project" }); return; }
    setMsg({ ok: true, text: status === "completed" ? "Project marked complete" : "Project reopened" });
    load();
  }
  async function complete() {
    const open = tasks.length - done;
    if (open && !(await confirm({ title: "Mark the project complete?", body: `${open} task${open === 1 ? " is" : "s are"} still open. They'll stop showing in everyone's task lists.`, action: "Mark complete" }))) return;
    setStatus("completed");
  }
  async function remove() {
    if (!(await confirm({ title: `Delete “${p.name}”?`, body: "Its tasks, comments, time logs and history go too. Invoices already made stay in Invoicing.", action: "Delete project", danger: true }))) return;
    const r = await api(`/api/projects/${id}`, { method: "DELETE" });
    if (r.ok) router.push("/projects/all"); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  }
  async function saveTemplate() {
    setMenu(false);
    const r = await api<{ name: string }>(`/api/projects/${id}/template`, { method: "POST", body: JSON.stringify({ name: p.name }) });
    setMsg(r.ok ? { ok: true, text: `Saved as template “${r.data.name}”. Pick it next time you start a project.` } : { ok: false, text: r.data.error ?? "Couldn't save the template" });
  }

  const TABS: [Tab, string, React.ElementType][] = [["board", "Board", LayoutGrid], ["list", "List", List], ["time", "Time", Clock], ["report", "Report", ClipboardList], ["activity", "Activity", History], ["details", "Details", FileText]];
  const sel = "px-2.5 py-1.5 rounded-lg border bg-background text-sm";
  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-[1400px] mx-auto w-full p-4 md:p-8 space-y-4">
        <Link href="/projects/all" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> All projects</Link>
        <header className="flex flex-wrap items-start gap-3">
          <span className="w-1.5 self-stretch rounded-full" style={{ background: p.color }} />
          <div className="mr-auto min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-bold">{p.name}</h1><StatusPill status={p.status} /></div>
            <p className="text-sm text-muted-foreground">
              {[data.client ? data.client.company || data.client.name : p.clientName, billingLine(p), p.dueDate ? `due ${fmtDate(p.dueDate)}` : null].filter(Boolean).join(" · ")}
            </p>
            <div className="w-64 max-w-full"><Progress done={done} total={tasks.length} color={p.color} /></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ShareInChat kind="project" id={p.id} />
            {invoiceable && <Link className={btnPrimary} href={`/invoicing/invoices/new?type=invoice&project=${p.id}`}><FileText className="w-4 h-4" /> Create invoice</Link>}
            {p.invoiceId && data.canInvoice && <Link className={btnGhost} href={`/invoicing/invoices/${p.invoiceId}`}><FileText className="w-4 h-4" /> View invoice</Link>}
            {canManage && !finished && p.status !== "cancelled" && <button className={allDone ? btnPrimary : btnGhost} onClick={complete}><CheckCircle2 className="w-4 h-4" /> Mark complete</button>}
            {canManage && (
              <div className="relative">
                <button className={btnGhost} aria-label="More actions" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><MoreHorizontal className="w-4 h-4" /></button>
                {menu && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
                    <div className="absolute right-0 z-20 mt-1 w-52 rounded-xl border bg-popover p-1 shadow-lg">
                      {finished && <button className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-muted" onClick={() => { setMenu(false); setStatus("active"); }}>Reopen project</button>}
                      {meta.me.admin && <button className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-muted" onClick={saveTemplate}>Save as template</button>}
                      <button className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-muted text-red-600" onClick={() => { setMenu(false); remove(); }}>Delete project</button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </header>

        {invoiceable && (
          <p className="rounded-lg border border-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 p-3 text-sm">
            This project is complete. <Link className="font-medium text-indigo-600 hover:underline" href={`/invoicing/invoices/new?type=invoice&project=${p.id}`}>Create its invoice</Link>: the client is filled in, you add the amount.
          </p>
        )}
        {allDone && !finished && canManage && p.status !== "cancelled" && (
          <p className="rounded-lg border border-green-300 bg-green-50 dark:bg-green-950/40 p-3 text-sm">Every task is done. Mark the project complete when the client has signed off{p.billingType === "fixed" ? ", then create its invoice" : ""}.</p>
        )}
        {p.billingType === "retainer" && data.canInvoice && <p className="text-xs text-muted-foreground">Ongoing work: bill it with a recurring invoice in Invoicing.</p>}

        <div role="tablist" className="flex gap-1 border-b overflow-x-auto">
          {TABS.map(([k, label, Icon]) => (
            <button key={k} role="tab" aria-selected={tab === k} title={label} onClick={() => setTab(k)}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm -mb-px border-b-2 whitespace-nowrap ${tab === k ? "border-indigo-600 font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              <Icon className="w-4 h-4" aria-hidden /> <span className={tab === k ? "" : "sr-only sm:not-sr-only"}>{label}</span>
            </button>
          ))}
        </div>

        {(tab === "board" || tab === "list") && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex-1 min-w-[180px] max-w-sm">
              <span className="sr-only">Search tasks</span>
              <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <input aria-label="Search tasks" className={field + " pl-8"} placeholder="Search tasks" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
            </label>
            <SelectField aria-label="Assigned to" className={sel} value={filter.who} onChange={(e) => setFilter({ ...filter, who: e.target.value })}>
              <option value="">Anyone</option><option value="me">Me</option><option value="none">Unassigned</option>
              {meta.team.filter((m) => m.id !== meta.me.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </SelectField>
            <SelectField aria-label="Priority" className={sel} value={filter.priority} onChange={(e) => setFilter({ ...filter, priority: e.target.value })}>
              <option value="">Any priority</option>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </SelectField>
            <SelectField aria-label="Due" className={sel} value={filter.due} onChange={(e) => setFilter({ ...filter, due: e.target.value })}>
              <option value="">Any due date</option><option value="overdue">Overdue</option><option value="week">Due in 7 days</option><option value="none">No due date</option>
            </SelectField>
            {meta.services.length > 0 && (
              <SelectField aria-label="Service" className={sel} value={filter.service} onChange={(e) => setFilter({ ...filter, service: e.target.value })}>
                <option value="">Any service</option>{meta.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}<option value="none">No service</option>
              </SelectField>
            )}
            {filtered && <button className="text-sm text-indigo-600 hover:underline" onClick={() => setFilter(NO_FILTER)}>Clear ({shown.length} of {tasks.length})</button>}
          </div>
        )}

        {tab === "board" && <Board tasks={shown} stages={stages} services={meta.services} onOpen={setOpenTask} onPatch={patchTask} onAdd={addInView} />}
        {tab === "list" && <TaskList tasks={shown} stages={stages} services={meta.services} doneIds={doneIds} onOpen={setOpenTask} onPatch={patchTask} onAdd={addInView} />}
        {tab === "time" && <TimeTab data={data} meta={meta} reload={load} setMsg={setMsg} />}
        {tab === "report" && <ReportView scope={{ project: p.id }} />}
        {tab === "activity" && (
          <section className="rounded-xl border bg-card p-4 md:p-6 max-w-3xl">
            <ActivityList items={data.activity} showTask empty="No changes yet." />
          </section>
        )}
        {tab === "details" && (
          <section className="rounded-xl border bg-card p-4 md:p-6 max-w-3xl space-y-4">
            {data.client && (
              <div className="rounded-lg bg-muted/40 p-3 text-sm flex flex-wrap gap-x-4 gap-y-1">
                <span className="font-medium">{data.client.company || data.client.name}</span>
                {data.client.company && <span>{data.client.name}</span>}
                {data.client.phone && <span>{data.client.phone}</span>}
                {data.client.email && <span>{data.client.email}</span>}
                <Link href="/contacts" className="text-indigo-600 hover:underline ml-auto">Contacts</Link>
              </div>
            )}
            {canManage ? (
              <ProjectForm key={p.updatedAt} meta={meta} initial={p} submitLabel="Save changes" onSubmit={async (body) => {
                delete body.templateId;
                const r = await api<Project>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) });
                if (!r.ok) return r.data.error ?? "Couldn't save";
                setData((d) => d && { ...d, project: r.data });
                setMsg({ ok: true, text: "Project saved" });
                load();
                return null;
              }} />
            ) : (
              <dl className="grid sm:grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs text-muted-foreground">Type</dt><dd>{billingLine(p)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Dates</dt><dd>{[p.startDate && fmtDate(p.startDate), p.dueDate && fmtDate(p.dueDate)].filter(Boolean).join(" → ") || "—"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Lead</dt><dd>{meta.team.find((m) => m.id === p.ownerId)?.name ?? "—"}</dd></div>
                {p.description && <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Notes</dt><dd className="whitespace-pre-wrap"><Linkify text={p.description} /></dd></div>}
                <p className="sm:col-span-2 text-xs text-muted-foreground">Only the project lead or a manager can change these.</p>
              </dl>
            )}
            {p.lastInvoicedOn && <p className="text-xs text-muted-foreground">Invoiced {fmtDate(p.lastInvoicedOn)}.</p>}
          </section>
        )}
      </div>

      {task && (
        <TaskDrawer key={task.id} task={task} stages={stages} meta={meta} canManage={canManage} onClose={() => setOpenTask(null)} onPatch={patchTask}
          onDeleted={() => { setData((d) => d && { ...d, tasks: d.tasks.filter((t) => t.id !== task.id) }); setOpenTask(null); }}
          onTimeLogged={load} setMsg={setMsg} confirm={confirm}
          onComments={(n) => setData((d) => d && { ...d, tasks: d.tasks.map((x) => (x.id === task.id ? { ...x, commentCount: n } : x)) })} />
      )}
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}

// ── Board ────────────────────────────────────────────────────────────────────

function Board({ tasks, stages, services, onOpen, onPatch, onAdd }: {
  tasks: Task[]; stages: Stage[]; services: Service[]; onOpen: (id: string) => void; onPatch: (id: string, v: Partial<Task>) => void; onAdd: (v: Partial<Task>) => Promise<boolean>;
}) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // Long columns show 50 cards at a time (a board with hundreds of tasks stays quick on phones)
  const [shownPer, setShownPer] = useState<Record<string, number>>({});
  const PAGE = 50;
  // Cards added or moved in since the board opened always show, even in a long column
  const [seen] = useState(() => new Set(tasks.map((t) => `${t.id}:${t.stage}`)));
  const visibleIn = (col: Task[], stage: string) => { const n = shownPer[stage] ?? PAGE; return col.filter((t, i) => i < n || !seen.has(`${t.id}:${t.stage}`)); };
  const hiddenIn = (col: Task[], stage: string) => col.length - visibleIn(col, stage).length;
  const byStage = (s: string) => tasks.filter((t) => t.stage === s).sort((a, b) => a.position - b.position);

  /** Drop on a column (end) or on a card (before it). Positions are spaced so one write moves one card. */
  function drop(stage: string, beforeId: string | null) {
    const id = drag;
    setDrag(null); setOver(null);
    if (!id) return;
    const col = byStage(stage).filter((t) => t.id !== id);
    const i = beforeId ? col.findIndex((t) => t.id === beforeId) : col.length;
    const prev = col[i - 1]?.position, next = col[i]?.position;
    const position = prev === undefined && next === undefined ? 1000 : prev === undefined ? next! - 1000 : next === undefined ? prev + 1000 : (prev + next) / 2;
    const t = tasks.find((x) => x.id === id);
    if (t && (t.stage !== stage || t.position !== position)) onPatch(id, { stage, position });
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-4 -mx-4 px-4 md:mx-0 md:px-0 snap-x">
      {stages.map((s) => {
        const col = byStage(s.id);
        return (
          <section key={s.id} aria-label={s.name}
            onDragOver={(e) => { e.preventDefault(); setOver(s.id); }} onDragLeave={() => setOver((o) => (o === s.id ? null : o))} onDrop={(e) => { e.preventDefault(); drop(s.id, null); }}
            className={`snap-start shrink-0 w-[82vw] sm:w-72 rounded-xl p-2 space-y-2 ${over === s.id ? "bg-indigo-50 dark:bg-indigo-950/40 ring-2 ring-indigo-300" : "bg-muted/50"}`}>
            <h2 className="flex items-center gap-2 px-1 pt-1 text-sm font-semibold">{s.name}<span className="text-xs font-normal text-muted-foreground">{col.length}</span>{s.done && <CheckSquare className="w-3.5 h-3.5 text-green-600" aria-label="Done column" />}</h2>
            <ul className="space-y-2 min-h-8">
              {visibleIn(col, s.id).map((t) => (
                <li key={t.id} draggable onDragStart={(e) => { setDrag(t.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", t.id); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(s.id); }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(s.id, t.id); }}
                  className={drag === t.id ? "opacity-40" : ""}>
                  <TaskCard t={t} done={s.done} services={services} onOpen={() => onOpen(t.id)} />
                </li>
              ))}
            </ul>
            {hiddenIn(col, s.id) > 0 && (
              <button type="button" className="w-full rounded-lg border border-dashed py-1.5 text-xs text-muted-foreground hover:bg-muted"
                onClick={() => setShownPer((m) => ({ ...m, [s.id]: (m[s.id] ?? PAGE) + PAGE }))}>
                Show {Math.min(PAGE, hiddenIn(col, s.id))} more of {hiddenIn(col, s.id)}
              </button>
            )}
            <QuickAdd placeholder={`Add to ${s.name}`} onAdd={(title) => onAdd({ title, stage: s.id })} />
          </section>
        );
      })}
    </div>
  );
}

function TaskCard({ t, done, services, onOpen }: { t: Task; done: boolean; services: Service[]; onOpen: () => void }) {
  const items = t.checklist.length, ticked = t.checklist.filter((c) => c.done).length;
  const late = isOverdue(t, done);
  return (
    <button type="button" onClick={onOpen} className="w-full text-left rounded-lg border bg-card p-2.5 space-y-2 shadow-sm hover:border-indigo-400 cursor-grab active:cursor-grabbing">
      <span className={`block text-sm ${done ? "line-through text-muted-foreground" : ""}`}>{t.title}</span>
      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
        <ServiceChip id={t.service} services={services} />
        {t.priority !== "normal" && <span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${PRIORITY[t.priority].dot}`} />{PRIORITY[t.priority].label}</span>}
        {t.dueDate && <span className={`flex items-center gap-1 ${late ? "text-red-600 font-medium" : ""}`}><CalendarClock className="w-3.5 h-3.5" />{dueLabel(t.dueDate)}</span>}
        {t.repeat !== "none" && <Repeat className="w-3.5 h-3.5" aria-label={`Repeats ${t.repeat}`} />}
        {t.remindAt && <span className="flex items-center gap-1" title="Reminder"><Bell className="w-3.5 h-3.5" />{remindLabel(t.remindAt)}</span>}
        {items > 0 && <span className="flex items-center gap-1"><CheckSquare className="w-3.5 h-3.5" />{ticked}/{items}</span>}
        {t.commentCount > 0 && <span className="flex items-center gap-1"><MessageSquare className="w-3.5 h-3.5" />{t.commentCount}</span>}
        {t.minutes > 0 && <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{hours(t.minutes)}</span>}
        {t.clientHidden && <span title="Hidden from client report"><EyeOff className="w-3.5 h-3.5" aria-label="Hidden from client report" /></span>}
        <span className="ml-auto"><Initials name={t.assigneeName} size={22} /></span>
      </span>
    </button>
  );
}

function QuickAdd({ placeholder, onAdd }: { placeholder: string; onAdd: (title: string) => Promise<boolean> }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!v.trim() || busy) return;
    setBusy(true);
    if (await onAdd(v.trim())) setV("");
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="flex items-center gap-1">
      <input className={field + " bg-card"} placeholder={placeholder} aria-label={placeholder} value={v} onChange={(e) => setV(e.target.value)} />
      <button disabled={!v.trim() || busy} aria-label="Add task" className="p-2 rounded-lg hover:bg-background disabled:opacity-40"><Plus className="w-4 h-4" /></button>
    </form>
  );
}

// ── List ─────────────────────────────────────────────────────────────────────

function TaskList({ tasks, stages, services, doneIds, onOpen, onPatch, onAdd }: {
  tasks: Task[]; stages: Stage[]; services: Service[]; doneIds: Set<string>; onOpen: (id: string) => void; onPatch: (id: string, v: Partial<Task>) => void; onAdd: (v: Partial<Task>) => Promise<boolean>;
}) {
  const [showDone, setShowDone] = useState(false);
  const firstDone = stages.find((s) => s.done)!.id, first = stages[0].id;
  const sorted = [...tasks].sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.position - b.position);
  const open = sorted.filter((t) => !doneIds.has(t.stage)), closed = sorted.filter((t) => doneIds.has(t.stage));
  const stageName = (id: string) => stages.find((s) => s.id === id)?.name ?? id;

  const Row = ({ t }: { t: Task }) => {
    const done = doneIds.has(t.stage);
    return (
      <li className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/40">
        <input type="checkbox" className="w-4 h-4" checked={done} aria-label={done ? "Mark not done" : "Mark done"} onChange={() => onPatch(t.id, { stage: done ? first : firstDone })} />
        <button type="button" onClick={() => onOpen(t.id)} className="min-w-0 flex-1 text-left">
          <span className={`flex items-center gap-1.5 text-sm min-w-0 ${done ? "line-through text-muted-foreground" : ""}`}><span className="truncate">{t.title}</span><ServiceChip id={t.service} services={services} /></span>
          <span className="block text-xs text-muted-foreground sm:hidden">{[stageName(t.stage), t.dueDate && dueLabel(t.dueDate)].filter(Boolean).join(" · ")}</span>
        </button>
        <span className="hidden sm:block text-xs text-muted-foreground w-24 truncate">{stageName(t.stage)}</span>
        <span className="hidden sm:flex items-center gap-1 w-20 text-xs"><span className={`w-2 h-2 rounded-full ${PRIORITY[t.priority].dot}`} />{PRIORITY[t.priority].label}</span>
        <span className={`hidden sm:block w-20 text-xs ${isOverdue(t, done) ? "text-red-600 font-medium" : "text-muted-foreground"}`}>{dueLabel(t.dueDate)}</span>
        <span className="w-6"><Initials name={t.assigneeName} size={22} /></span>
      </li>
    );
  };
  return (
    <div className="rounded-xl border bg-card max-w-4xl">
      <div className="p-3 border-b"><QuickAdd placeholder="Add a task" onAdd={(title) => onAdd({ title })} /></div>
      {open.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No open tasks.</p>}
      <ul className="divide-y">{open.map((t) => <Row key={t.id} t={t} />)}</ul>
      {closed.length > 0 && (
        <div className="border-t">
          <button className="w-full text-left px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40" onClick={() => setShowDone((s) => !s)}>{showDone ? "Hide" : "Show"} done ({closed.length})</button>
          {showDone && <ul className="divide-y border-t">{closed.map((t) => <Row key={t.id} t={t} />)}</ul>}
        </div>
      )}
    </div>
  );
}

// ── Time ─────────────────────────────────────────────────────────────────────

function LogTime({ projectId, tasks, taskId, onDone, setMsg, compact }: { projectId: string; tasks?: Task[]; taskId?: string; onDone: () => void; setMsg: (m: Msg) => void; compact?: boolean }) {
  const [f, setF] = useState({ dur: "", date: "", taskId: taskId ?? "", note: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF((v) => ({ ...v, date: todayISO() })); }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const minutes = parseDuration(f.dur);
    if (!minutes || Number.isNaN(minutes)) { setMsg({ ok: false, text: "Enter time like 1.5, 1:30 or 45m" }); return; }
    setBusy(true);
    const r = await api(`/api/projects/${projectId}/time`, { method: "POST", body: JSON.stringify({ minutes, date: f.date, taskId: f.taskId || null, note: f.note }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't log the time" }); return; }
    setF((v) => ({ ...v, dur: "", note: "" }));
    setMsg({ ok: true, text: `${hours(minutes)} logged` });
    onDone();
  }
  return (
    <form onSubmit={submit} className={`grid gap-2 ${compact ? "grid-cols-2" : "sm:grid-cols-[110px_150px_1fr_1fr_auto]"} items-end`}>
      <label className="space-y-1"><span className="block text-xs text-muted-foreground">Time</span><input className={field} placeholder="1:30" required value={f.dur} onChange={(e) => setF({ ...f, dur: e.target.value })} /></label>
      <label className="space-y-1"><span className="block text-xs text-muted-foreground">Date</span><input className={field} type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
      {tasks && (
        <label className="space-y-1"><span className="block text-xs text-muted-foreground">Task (optional)</span>
          <SelectField className={field} value={f.taskId} onChange={(e) => setF({ ...f, taskId: e.target.value })}><option value="">General</option>{tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</SelectField>
        </label>
      )}
      <label className={`space-y-1 ${compact ? "col-span-2" : ""}`}><span className="block text-xs text-muted-foreground">What you did</span><input className={field} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <button disabled={busy} className={btnPrimary}>{busy ? "Logging…" : "Log time"}</button>
    </form>
  );
}

function TimeTab({ data, meta, reload, setMsg }: { data: Data; meta: Meta; reload: () => void; setMsg: (m: Msg) => void }) {
  const { project: p, time } = data;
  const total = time.reduce((s, l) => s + l.minutes, 0);
  const weekAgo = (() => { const d = new Date(); d.setDate(d.getDate() - 6); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const week = time.filter((l) => l.date >= weekAgo).reduce((s, l) => s + l.minutes, 0);
  const byPerson = Object.entries(time.reduce<Record<string, number>>((m, l) => { const k = l.userName ?? "Someone"; m[k] = (m[k] ?? 0) + l.minutes; return m; }, {})).sort((a, b) => b[1] - a[1]);
  async function del(l: TimeLog) {
    const r = await api(`/api/projects/${p.id}/time?timeId=${l.id}`, { method: "DELETE" });
    if (!r.ok) setMsg({ ok: false, text: r.data.error ?? "Couldn't remove it" }); else reload();
  }
  return (
    <div className="space-y-4 max-w-5xl">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Total logged</p><p className="text-lg font-semibold tabular-nums">{hours(total)}</p></div>
        <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Last 7 days</p><p className="text-lg font-semibold tabular-nums">{hours(week)}</p></div>
        {byPerson.length > 0 && (
          <div className="rounded-xl border bg-card p-3 col-span-2 sm:col-span-1"><p className="text-xs text-muted-foreground">By person</p>
            <ul className="text-sm mt-1 space-y-0.5">{byPerson.slice(0, 4).map(([n, m]) => <li key={n} className="flex justify-between gap-2"><span className="truncate">{n}</span><span className="tabular-nums">{hours(m)}</span></li>)}</ul></div>
        )}
      </div>
      <section className="rounded-xl border bg-card p-4 space-y-3">
        <h2 className="font-semibold text-sm">Log time</h2>
        <LogTime projectId={p.id} tasks={data.tasks} onDone={reload} setMsg={setMsg} />
      </section>
      <section className="rounded-xl border bg-card overflow-x-auto">
        {time.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">No time logged yet.</p> : (
          <table className="w-full text-sm min-w-[560px]">
            <thead className="text-left text-xs text-muted-foreground border-b"><tr><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Who</th><th className="px-3 py-2 font-medium">Task / note</th><th className="px-3 py-2 font-medium text-right">Time</th><th className="w-10" /></tr></thead>
            <tbody>
              {time.map((l) => (
                <tr key={l.id} className="border-b last:border-0">
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(l.date)}</td>
                  <td className="px-3 py-2">{l.userName ?? "—"}</td>
                  <td className="px-3 py-2"><span className="block">{l.taskTitle ?? "General"}</span>{l.note && <span className="block text-xs text-muted-foreground">{l.note}</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{hours(l.minutes)}</td>
                  <td className="px-2">{(l.userId === meta.me.id || data.canManage) && <button aria-label="Remove entry" className="p-1.5 rounded hover:bg-muted" onClick={() => del(l)}><Trash2 className="w-4 h-4" /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

// ── Task drawer ──────────────────────────────────────────────────────────────

type Comment = { id: string; userId: string | null; userName: string | null; body: string; createdAt: string };

export function TaskDrawer({ task, stages, meta, canManage, onClose, onPatch, onDeleted, onTimeLogged, setMsg, confirm, onComments }: {
  task: Task; stages: Stage[]; meta: Meta; canManage: boolean; onClose: () => void; onPatch: (id: string, v: Partial<Task>) => Promise<void>;
  onDeleted: () => void; onTimeLogged: () => void; setMsg: (m: Msg) => void; confirm: ReturnType<typeof useConfirm>["confirm"]; onComments: (n: number) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description ?? "");
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [comment, setComment] = useState("");
  const [item, setItem] = useState("");
  const [logging, setLogging] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const t = task;
  // What this person may change (a first guess, then the server's answer)
  const [rights, setRights] = useState<Rights>(() => ({
    edit: canManage || task.createdBy === meta.me.id || task.assigneeId === meta.me.id,
    reassign: canManage || task.createdBy === meta.me.id, manage: canManage,
  }));
  const [projects, setProjects] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => { api<{ projects: { id: string; name: string }[] }>("/api/projects?status=open").then((r) => setProjects(r.ok ? r.data.projects.map((x) => ({ id: x.id, name: x.name })) : [])); }, []);

  const [history, setHistory] = useState<Activity[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  // Comments and history; the history refreshes after each change to the task
  const histKey = [t.stage, t.assigneeId, t.dueDate, t.priority, t.title, t.description, t.checklist.filter((c) => c.done).length, t.remindAt, t.minutes, comments?.length].join("|");
  useEffect(() => {
    const h = setTimeout(() => api<{ comments: Comment[]; activity: Activity[]; rights?: Rights }>(`/api/projects/tasks/${t.id}`).then((r) => {
      setComments((c) => c ?? (r.ok ? r.data.comments : []));
      setHistory(r.ok ? r.data.activity : []);
      if (r.ok && r.data.rights) setRights(r.data.rights);
    }), 400);
    return () => clearTimeout(h);
  }, [t.id, histKey]);
  useEffect(() => {
    panel.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const set = (v: Partial<Task>) => onPatch(t.id, v);
  const saveTitle = () => { const v = title.trim(); if (!v) setTitle(t.title); else if (v !== t.title) set({ title: v }); };
  const saveDesc = () => { if (desc !== (t.description ?? "")) set({ description: desc || null }); };
  const setChecklist = (c: Task["checklist"]) => set({ checklist: c });

  async function addComment(e: FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    const r = await api<Comment>(`/api/projects/tasks/${t.id}/comments`, { method: "POST", body: JSON.stringify({ body: comment }) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't post" }); return; }
    const next = [...(comments ?? []), r.data];
    setComments(next); setComment(""); onComments(next.length);
  }
  async function delComment(c: Comment) {
    const r = await api(`/api/projects/tasks/${t.id}/comments?commentId=${c.id}`, { method: "DELETE" });
    if (r.ok) { const next = (comments ?? []).filter((y) => y.id !== c.id); setComments(next); onComments(next.length); }
    else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete the comment" });
  }
  async function del() {
    if (!(await confirm({ title: "Delete this task?", body: "Its comments go too. Time logged on it stays on the project.", action: "Delete task", danger: true }))) return;
    const r = await api(`/api/projects/tasks/${t.id}`, { method: "DELETE" });
    if (r.ok) onDeleted(); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  }

  const canDelete = rights.edit;
  const canDelComment = (c: Comment) => c.userId === meta.me.id || (t.projectId ? rights.manage : meta.me.manager);
  const label = "block text-xs font-medium text-muted-foreground mb-1";
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex justify-end">
        <div className="absolute inset-0 bg-black/30" onClick={onClose} />
        <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Task" className="relative w-full sm:max-w-lg h-full bg-background shadow-2xl flex flex-col outline-none">
          <div className="flex items-center gap-2 px-4 py-3 border-b">
            <span className="text-xs text-muted-foreground mr-auto truncate">{t.projectName ?? "Task (no project)"}</span>
            {t.projectId && <ShareInChat kind="project-task" id={t.id} />}
            {canDelete && <button aria-label="Delete task" className="p-2 rounded-lg hover:bg-muted text-red-600" onClick={del}><Trash2 className="w-4 h-4" /></button>}
            <button aria-label="Close" className="p-2 rounded-lg hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {!rights.edit && <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">You can see and comment on this task. Only the person it&apos;s assigned to, whoever added it or the project lead can change it.</p>}
            <fieldset disabled={!rights.edit} className="space-y-5 min-w-0 border-0 p-0 m-0 disabled:[&_input]:opacity-70 disabled:[&_textarea]:opacity-70">
            <textarea aria-label="Task title" rows={1} className="w-full resize-none bg-transparent text-lg font-semibold outline-none focus:ring-2 ring-indigo-300 rounded-md px-1 -mx-1" value={title}
              onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }} />

            <div className="grid grid-cols-2 gap-3">
              <label><span className={label}>Column</span>
                <SelectField className={field} value={t.stage} onChange={(e) => set({ stage: e.target.value })}>{stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
              </label>
              <label><span className={label}>Assigned to</span>
                <SelectField className={field} disabled={!rights.reassign} title={rights.reassign ? undefined : "Only whoever added it or the project lead can reassign it"} value={t.assigneeId ?? ""} onChange={(e) => set({ assigneeId: e.target.value || null, assigneeName: meta.team.find((m) => m.id === e.target.value)?.name ?? null })}>
                  <option value="">Nobody</option>{meta.team.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === meta.me.id ? " (me)" : ""}</option>)}
                </SelectField>
              </label>
              <label><span className={label}>Due</span><input className={field} type="date" value={t.dueDate ?? ""} onChange={(e) => set({ dueDate: e.target.value || null })} /></label>
              {meta.services.length > 0 && <label className="col-span-2"><span className={label}>Service</span>
                <SelectField className={field} value={t.service && meta.services.some((s) => s.id === t.service) ? t.service : ""} onChange={(e) => set({ service: e.target.value || null })}>
                  <option value="">No service</option>{meta.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </SelectField>
              </label>}
              <label><span className={label}>Priority</span>
                <SelectField className={field} value={t.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</SelectField>
              </label>
              <div className="col-span-2"><span className={label}>Repeat</span>
                <RepeatPicker className={field} value={t.repeat} onChange={(r) => set({ repeat: r })} />
                {t.repeat !== "none" && <span className="block text-xs text-muted-foreground mt-1">When it&apos;s marked done, the next one is added with its new due date.</span>}
              </div>
              {rights.manage && <label className="col-span-2"><span className={label}>Project</span>
                <SelectField className={field} value={t.projectId ?? ""} onChange={(e) => set({ projectId: e.target.value || null, projectName: projects?.find((x) => x.id === e.target.value)?.name ?? null })}>
                  <option value="">No project (a task on its own)</option>
                  {t.projectId && !projects?.some((x) => x.id === t.projectId) && <option value={t.projectId}>{t.projectName}</option>}
                  {(projects ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </SelectField>
              </label>}
              <Reminder value={t.remindAt} onChange={(v) => set({ remindAt: v })} />
              {t.projectId && rights.manage && (
                <label className="col-span-2 flex items-center gap-2 text-sm">
                  <input type="checkbox" className="w-4 h-4" checked={t.clientHidden} onChange={(e) => set({ clientHidden: e.target.checked })} />
                  Hide from client report <span className="text-xs text-muted-foreground">(internal work)</span>
                </label>
              )}
            </div>
            <p className="text-xs text-muted-foreground -mt-2">
              {t.assigneeId ? `${t.assigneeName ?? "The assignee"} gets` : t.projectId ? "The project lead gets" : "Whoever added it gets"} reminders the day before, on the due date and if it&apos;s overdue.
            </p>

            <label className="block"><span className={label}>Description</span>
              <textarea className={field} rows={4} placeholder="Details, links, what done looks like" value={desc} onChange={(e) => setDesc(e.target.value)} onBlur={saveDesc} />
            </label>

            <div>
              <span className={label}>Checklist{t.checklist.length ? ` · ${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` : ""}</span>
              <ul className="space-y-1">
                {t.checklist.map((c, i) => (
                  <li key={i} className="flex items-center gap-2 group">
                    <input type="checkbox" className="w-4 h-4" checked={c.done} onChange={() => setChecklist(t.checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))} aria-label={c.text} />
                    <span className={`text-sm flex-1 ${c.done ? "line-through text-muted-foreground" : ""}`}>{c.text}</span>
                    <button aria-label={`Remove ${c.text}`} className="p-1 rounded opacity-60 hover:opacity-100 hover:bg-muted" onClick={() => setChecklist(t.checklist.filter((_, j) => j !== i))}><X className="w-3.5 h-3.5" /></button>
                  </li>
                ))}
              </ul>
              <form className="flex gap-1 mt-1" onSubmit={(e) => { e.preventDefault(); if (item.trim()) { setChecklist([...t.checklist, { text: item.trim(), done: false }]); setItem(""); } }}>
                <input className={field} placeholder="Add an item" aria-label="Add a checklist item" value={item} onChange={(e) => setItem(e.target.value)} />
                <button disabled={!item.trim()} className={btnGhost}>Add</button>
              </form>
            </div>
            </fieldset>

            {t.projectId && <div className="space-y-2">
              <div className="flex items-center"><span className={label + " !mb-0 mr-auto"}>Time{t.minutes ? ` · ${hours(t.minutes)} logged` : ""}</span>
                <button className="text-xs text-indigo-600 hover:underline" onClick={() => setLogging((l) => !l)}>{logging ? "Cancel" : "Log time"}</button></div>
              {logging && <LogTime compact projectId={t.projectId} taskId={t.id} setMsg={setMsg} onDone={() => { setLogging(false); onTimeLogged(); }} />}
            </div>}

            <div className="space-y-2">
              <span className={label}>Comments</span>
              {comments === null ? <div className="skeleton h-10 rounded-lg" /> : comments.length === 0 ? <p className="text-sm text-muted-foreground">No comments yet.</p> : (
                <ul className="space-y-3">
                  {comments.map((c) => (
                    <li key={c.id} className="flex gap-2">
                      <Initials name={c.userName ?? "?"} size={26} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs"><span className="font-medium">{c.userName ?? "Someone"}</span> <span className="text-muted-foreground">{new Date(c.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
                          {canDelComment(c) && <button className="ml-2 text-muted-foreground hover:text-red-600" onClick={() => delComment(c)}>Delete</button>}</p>
                        <p className="text-sm whitespace-pre-wrap break-words"><Linkify text={c.body} /></p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2 border-t pt-4">
              <button className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setShowHistory((h) => !h)} aria-expanded={showHistory}>
                <History className="w-3.5 h-3.5" /> {showHistory ? "Hide" : "Show"} history{history ? ` (${history.length})` : ""}
              </button>
              {showHistory && (history === null ? <div className="skeleton h-10 rounded-lg" /> : <ActivityList items={history} empty="No changes yet." />)}
              <p className="text-xs text-muted-foreground">Added by {t.createdByName ?? "someone"} on {new Date(t.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
            </div>
          </div>
          <CommentBox team={meta.team} meId={meta.me.id} value={comment} onChange={setComment} onSubmit={addComment} />
        </div>
      </div>
    </Portal>
  );
}

/** One-off reminder: a date and time, shown in this device's time. */
export function Reminder({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const local = (iso: string) => { const d = new Date(iso); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const at = (days: number, hour: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
  const quick = "text-xs px-2 py-1 rounded-md border hover:bg-muted";
  return (
    <div className="col-span-2 space-y-1">
      <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground"><Bell className="w-3.5 h-3.5" /> Remind me</span>
      <div className="flex flex-wrap items-center gap-2">
        <input type="datetime-local" aria-label="Reminder time" className={field + " !w-auto"} value={value ? local(value) : ""} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />
        {!value && <><button type="button" className={quick} onClick={() => onChange(new Date(Date.now() + 3600e3).toISOString())}>In 1 hour</button><button type="button" className={quick} onClick={() => onChange(at(1, 9))}>Tomorrow 9 am</button></>}
        {value && <button type="button" className="text-xs text-muted-foreground hover:text-red-600" onClick={() => onChange(null)}>Remove</button>}
      </div>
    </div>
  );
}

/** Comment box with @mentions: typing @ suggests teammates; they get notified. */
function CommentBox({ team, meId, value, onChange, onSubmit }: { team: Meta["team"]; meId: string; value: string; onChange: (v: string) => void; onSubmit: (e: FormEvent) => void }) {
  const m = value.match(/(?:^|\s)@([\p{L}\d]*)$/u);
  const matches = m ? team.filter((u) => u.id !== meId && u.name.toLowerCase().startsWith(m[1].toLowerCase())).slice(0, 5) : [];
  const pick = (name: string) => onChange(value.replace(/@([\p{L}\d]*)$/u, `@${name.split(/\s+/)[0]} `));
  return (
    <form onSubmit={onSubmit} className="relative border-t p-3 space-y-1 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      {matches.length > 0 && (
        <ul className="absolute bottom-full left-3 mb-1 w-56 rounded-lg border bg-popover shadow-lg overflow-hidden">
          {matches.map((u) => <li key={u.id}><button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(u.name)}>{u.name}</button></li>)}
        </ul>
      )}
      <div className="flex gap-2">
        <input className={field} placeholder="Comment (type @ to tag)" aria-label="Write a comment" value={value} onChange={(e) => onChange(e.target.value)} />
        <button disabled={!value.trim()} className={btnPrimary}>Post</button>
      </div>
    </form>
  );
}
