/**
 * DBS Easy Projects: what happens after a change. Each change is written to the activity
 * history and the right people are told (in-app bell + push), never the person who made it.
 *
 * Who hears what:
 *  - assigned a task → the new assignee
 *  - someone else moves, re-dates or re-prioritises your task → its assignee
 *  - a task is finished → whoever created it and the project lead
 *  - a comment → the assignee, creator, project lead and earlier commenters; @Name mentions too
 *  - made project lead / project status changes → the lead
 *  - reminders: a task's own reminder time, and due tomorrow / due today / overdue (to the
 *    assignee, or the project lead if nobody is assigned), from 9 am team time
 */
import db, { toPublicUser, type PublicUser } from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { notify } from "@/lib/notifications";
import {
  canSeeTask, commenters, dayKey, getProject, getStages, logActivity, markDueNotice, markReminded, reminderCandidates, teamTz,
  type Project, type TaskRow,
} from "@/lib/projects-db";

const taskUrl = (t: { projectId: string | null; id: string }) => (t.projectId ? `/projects/p/${t.projectId}?task=${t.id}` : `/projects/tasks?task=${t.id}`);
const where = (t: { projectName: string | null }) => (t.projectName ? ` · ${t.projectName}` : "");
const stageName = (id: string) => getStages().find((s) => s.id === id)?.name ?? id;
const isDone = (id: string) => !!getStages().find((s) => s.id === id)?.done;
const userName = (id: string | null) => (id ? db.user.findById(id)?.name ?? "someone" : "nobody");
const fmt = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "no date");
const uniq = (ids: (string | null | undefined)[], except?: string | null) => [...new Set(ids.filter((x): x is string => !!x && x !== except))];

function tell(to: string[], title: string, t: TaskRow, actorId: string | null) {
  if (to.length) void notify(to, { kind: "task", title, body: `${t.title}${where(t)}`, url: taskUrl(t) }, actorId);
}

export function projectCreated(actor: PublicUser, p: Project) {
  logActivity({ projectId: p.id, userId: actor.id, kind: "project", text: "created the project" });
  if (p.ownerId && p.ownerId !== actor.id) void notify([p.ownerId], { kind: "task", title: "You're leading a new project", body: p.name, url: `/projects/p/${p.id}` }, actor.id);
}

const STATUS_LABEL: Record<string, string> = { planning: "Planning", active: "Active", on_hold: "On hold", completed: "Completed", cancelled: "Cancelled" };
export function projectUpdated(actor: PublicUser, before: Project, after: Project) {
  const log = (text: string) => logActivity({ projectId: after.id, userId: actor.id, kind: "project", text });
  if (before.status !== after.status) {
    log(`changed the project status to ${STATUS_LABEL[after.status]}`);
    if (after.ownerId && after.ownerId !== actor.id) void notify([after.ownerId], { kind: "task", title: `Project ${STATUS_LABEL[after.status].toLowerCase()}`, body: after.name, url: `/projects/p/${after.id}` }, actor.id);
  }
  if (before.ownerId !== after.ownerId) {
    log(`made ${userName(after.ownerId)} the project lead`);
    if (after.ownerId) void notify([after.ownerId], { kind: "task", title: "You're now leading a project", body: after.name, url: `/projects/p/${after.id}` }, actor.id);
  }
  if (before.dueDate !== after.dueDate) log(`changed the project due date to ${fmt(after.dueDate)}`);
  if (before.name !== after.name) log(`renamed the project from “${before.name}”`);
}

export function taskCreated(actor: PublicUser, t: TaskRow) {
  logActivity({ projectId: t.projectId, taskId: t.id, userId: actor.id, kind: "task", text: `added the task${t.assigneeId ? ` for ${userName(t.assigneeId)}` : ""}` });
  if (t.assigneeId) tell([t.assigneeId], "New task for you", t, actor.id);
}

export function taskUpdated(actor: PublicUser, before: TaskRow, after: TaskRow, next: TaskRow | null) {
  const log = (text: string) => logActivity({ projectId: after.projectId, taskId: after.id, userId: actor.id, kind: "task", text });
  const forAssignee: string[] = [];
  if (before.stage !== after.stage) {
    const done = isDone(after.stage);
    log(done ? "marked it done" : `moved it to ${stageName(after.stage)}`);
    if (done) {
      const lead = after.projectId ? getProject(after.projectId)?.ownerId : null;
      tell(uniq([after.createdBy, lead], actor.id), `Done: ${after.title}`, after, actor.id);
      if (next) logActivity({ projectId: next.projectId, taskId: next.id, userId: actor.id, kind: "task", text: `repeat added, due ${fmt(next.dueDate)}` });
    } else forAssignee.push(`moved to ${stageName(after.stage)}`);
  }
  if (before.assigneeId !== after.assigneeId) {
    log(after.assigneeId ? `assigned it to ${userName(after.assigneeId)}` : "unassigned it");
    if (after.assigneeId) tell([after.assigneeId], "Task assigned to you", after, actor.id);
  }
  if (before.dueDate !== after.dueDate) { log(`changed the due date to ${fmt(after.dueDate)}`); forAssignee.push(`due ${fmt(after.dueDate)}`); }
  if (before.priority !== after.priority) { log(`set priority to ${after.priority}`); if (after.priority === "urgent" || after.priority === "high") forAssignee.push(`${after.priority} priority`); }
  if (before.title !== after.title) log(`renamed it from “${before.title}”`);
  if (before.projectId !== after.projectId) log(after.projectId ? `moved it to the project ${after.projectName}` : "took it out of its project");
  if ((before.description ?? "") !== (after.description ?? "")) log("updated the description");
  const ticked = after.checklist.filter((c) => c.done && !before.checklist.some((b) => b.text === c.text && b.done));
  for (const c of ticked) log(`ticked “${c.text}”`);
  if (before.remindAt !== after.remindAt && after.remindAt) log("set a reminder");
  // Changes by someone else go to the assignee (unless they just got the "assigned" message)
  if (forAssignee.length && after.assigneeId && after.assigneeId === before.assigneeId && after.assigneeId !== actor.id) {
    tell([after.assigneeId], `${actor.name}: ${forAssignee.join(", ")}`, after, actor.id);
  }
}

export function taskDeleted(actor: PublicUser, t: TaskRow) {
  logActivity({ projectId: t.projectId, userId: actor.id, kind: "task", text: `deleted the task “${t.title}”` });
  if (t.assigneeId && t.assigneeId !== actor.id) tell([t.assigneeId], "Task deleted", t, actor.id);
}

/** Team members (with Projects) whose first or full name follows an @ in the text. */
function mentioned(body: string): string[] {
  const text = body.toLowerCase();
  return db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "projects"))
    .filter((u) => {
      const full = u.name.toLowerCase().trim(), first = full.split(/\s+/)[0].replace(/[^\p{L}\p{N}]/gu, "");
      if (!full) return false;
      if (text.includes("@" + full.replace(/\s+/g, "")) || text.includes("@" + full)) return true;
      // @First, as a whole word in any script (not a prefix of a longer name)
      return !!first && new RegExp(`@${first}(?![\\p{L}\\p{N}])`, "u").test(text);
    })
    .map((u) => u.id);
}

export function commentAdded(actor: PublicUser, t: TaskRow, body: string) {
  logActivity({ projectId: t.projectId, taskId: t.id, userId: actor.id, kind: "comment", text: "commented" });
  const p = t.projectId ? getProject(t.projectId) : null;
  const snippet = body.length > 80 ? body.slice(0, 77) + "…" : body;
  // @mentions first (only people who can open the project)
  const ment = uniq(mentioned(body), actor.id).filter((id) => {
    const u = db.user.findById(id);
    return !!u && canSeeTask(toPublicUser(u), t);
  });
  if (ment.length) void notify(ment, { kind: "task", title: `${actor.name} mentioned you`, body: `${t.title}: ${snippet}`, url: taskUrl(t) }, actor.id);
  // Only people who can still open the task (someone taken off the project stops hearing about it)
  const others = uniq([t.assigneeId, t.createdBy, p?.ownerId, ...commenters(t.id)], actor.id).filter((id) => !ment.includes(id)).filter((id) => {
    const u = db.user.findById(id);
    return !!u?.active && canSeeTask(toPublicUser(u), t);
  });
  if (others.length) void notify(others, { kind: "task", title: `${actor.name} commented`, body: `${t.title}: ${snippet}`, url: taskUrl(t) }, actor.id);
}

export function timeLogged(actor: PublicUser, projectId: string, taskId: string | null, minutes: number) {
  const h = minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}` : `${minutes}m`;
  logActivity({ projectId, taskId, userId: actor.id, kind: "time", text: `logged ${h}` });
}

// ── Reminders ───────────────────────────────────────────────────────────────

const hourNow = () => { try { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: teamTz(), hour: "2-digit", hour12: false }).format(new Date())) % 24; } catch { return new Date().getUTCHours(); } };
const shift = (k: string, n: number) => new Date(Date.parse(k + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

/** Called every minute from instrumentation.ts. */
export async function runProjectReminders() {
  const today = dayKey(), tomorrow = shift(today, 1);
  const morning = hourNow() >= 9;
  for (const t of reminderCandidates(tomorrow)) {
    // 1. A reminder someone set on the task
    if (t.remindAt && !t.remindedAt && t.remindAt <= new Date().toISOString()) {
      markReminded(t.id);
      await notify(uniq([t.assigneeId, t.remindBy]), { kind: "task", title: "Reminder", body: `${t.title}${where(t)}`, url: taskUrl(t) });
    }
    // 2. Due dates: once each for "tomorrow", "today" and "overdue", sent from 9 am
    if (!t.dueDate || !morning) continue;
    const kind = t.dueDate === tomorrow ? "tomorrow" : t.dueDate === today ? "today" : t.dueDate < today ? "overdue" : null;
    if (!kind) continue;
    const key = `${kind}:${t.dueDate}`;
    if (t.dueNotice === key) continue;
    markDueNotice(t.id, key);
    const to = uniq([t.assigneeId ?? t.ownerId ?? t.createdBy]);
    const title = kind === "tomorrow" ? "Due tomorrow" : kind === "today" ? "Due today" : `Overdue since ${fmt(t.dueDate)}`;
    if (to.length) await notify(to, { kind: "task", title, body: `${t.title}${where(t)}`, url: taskUrl(t) });
  }
}
