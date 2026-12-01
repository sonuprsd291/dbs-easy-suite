/** DBS Easy Projects: guards and input checks shared by the API routes. */
import { enabledModules } from "@/lib/licence";
import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser, type PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { moduleOn } from "@/lib/modules";
import { userHasApp } from "@/lib/apps";
import { validRepeat } from "@/lib/task-repeat";
import { BILLING_TYPES, PRIORITIES, PROJECT_STATUSES, canSeeProject, canSeeTask, getProject, getServices, getTask, isAssignedIn, seesAllProjects, type Project, type ProjectInput, type TaskInput, type TaskRow } from "@/lib/projects-db";

export const projectsOn = () => moduleOn(enabledModules(), "projects");

export function requireProjectsUser(req: NextRequest): { user: PublicUser } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!projectsOn()) return { error: NextResponse.json({ error: "Projects is switched off" }, { status: 404 }) };
  return { user: auth.user };
}

/** The project if this person may see it (404 otherwise, so ids can't be probed). */
export function visibleProject(user: PublicUser, id: string): Project | null {
  const p = getProject(id);
  return p && canSeeProject(user, p) ? p : null;
}
/** A task this person may see, with its project (null for a task on its own). */
export function visibleTask(user: PublicUser, id: string): { task: TaskRow; project: Project | null } | null {
  const task = getTask(id);
  if (!task || !canSeeTask(user, task)) return null;
  return { task, project: task.projectId ? getProject(task.projectId) : null };
}
/** May change or delete a task: its creator or assignee, the project lead, or a manager. */
export const canEditTask = (user: PublicUser, t: TaskRow, p: Project | null) =>
  seesAllProjects(user) || t.createdBy === user.id || t.assigneeId === user.id || (!!p && canManageProject(user, p));
/** Change settings, billing or delete: admins, Project managers and the project's owner. */
export const canManageProject = (user: PublicUser, p: Project) => seesAllProjects(user) || p.ownerId === user.id || p.createdBy === user.id;
/** What someone may do to a task: edit it at all; reassign it (its creator too); move it or hide it from the client report (lead or manager). */
export function taskRights(user: PublicUser, t: TaskRow, p: Project | null) {
  const edit = canEditTask(user, t, p);
  const manage = p ? canManageProject(user, p) : seesAllProjects(user) || t.createdBy === user.id;
  return { edit, reassign: manage || (edit && t.createdBy === user.id), manage };
}
/** Is this person already part of the project (lead, creator, member, or assigned a task in it)? */
export const onProject = (userId: string, p: Project) => p.ownerId === userId || p.createdBy === userId || p.members.includes(userId) || isAssignedIn(p.id, userId);
/**
 * Can `assigneeId` be given a task in `p`? They need the Projects app; and unless the person assigning manages the
 * project, they must already be on it (assigning someone opens the whole project to them).
 */
export function assignError(user: PublicUser, p: Project | null, assigneeId: string | null | undefined): string | null {
  if (!assigneeId) return null;
  const u = db.user.findById(assigneeId);
  if (!u?.active || !userHasApp(toPublicUser(u), "projects")) return "That teammate doesn't use Projects";
  if (p && !canManageProject(user, p) && !onProject(assigneeId, p)) return "Only the project lead can give tasks to people who aren't on the project yet";
  return null;
}
/** May make invoices in Invoicing: admins, and Invoicing accountants. */
export const canInvoice = (user: PublicUser) =>
  enabledModules().includes("invoice") && (user.role === "admin" || (userHasApp(user, "invoice") && user.appRoles?.invoice === "accountant"));
export const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
/** A real calendar date (2026-02-31 is refused, not rolled over to March). */
export const isRealDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
const date = (v: unknown) => (v === null || v === "" ? null : isRealDate(v) ? v : undefined);
const activeUser = (id: unknown) => typeof id === "string" && !!db.user.findById(id)?.active;

/** Project fields from a body; `partial` allows leaving things out (PATCH). */
export function cleanProject(b: Record<string, unknown>, partial = false): { error: string } | { value: Partial<ProjectInput> } {
  const v: Partial<ProjectInput> = {};
  if (b.name !== undefined || !partial) { const n = str(b.name, 200); if (!n) return { error: "Give the project a name" }; v.name = n; }
  if (b.description !== undefined) v.description = str(b.description, 5000) || null;
  if (b.contactId !== undefined) {
    if (b.contactId && !db.contact.findById(String(b.contactId))) return { error: "That client isn't in Contacts" };
    v.contactId = b.contactId ? String(b.contactId) : null;
  }
  if (b.clientName !== undefined) v.clientName = str(b.clientName, 200) || null;
  if (b.status !== undefined) { if (!PROJECT_STATUSES.includes(b.status as never)) return { error: "Unknown status" }; v.status = b.status as ProjectInput["status"]; }
  if (b.billingType !== undefined) { if (!BILLING_TYPES.includes(b.billingType as never)) return { error: "Unknown project type" }; v.billingType = b.billingType as ProjectInput["billingType"]; }
  for (const k of ["startDate", "dueDate"] as const) if (b[k] !== undefined) { const x = date(b[k]); if (x === undefined) return { error: "Dates must be valid" }; v[k] = x; }
  if (v.startDate && v.dueDate && v.dueDate < v.startDate) return { error: "The due date is before the start date" };
  if (b.ownerId !== undefined) { if (b.ownerId && !activeUser(b.ownerId)) return { error: "Choose who leads the project" }; v.ownerId = b.ownerId ? String(b.ownerId) : null; }
  if (b.members !== undefined) v.members = (Array.isArray(b.members) ? b.members : []).filter(activeUser).map(String).slice(0, 50);
  if (b.color !== undefined) { const c = str(b.color, 7); if (!c || !/^#[0-9a-fA-F]{6}$/.test(c)) return { error: "Colour must look like #6366f1" }; v.color = c; }
  return { value: v };
}

export function cleanTask(b: Record<string, unknown>, partial = false): { error: string } | { value: Partial<TaskInput> } {
  const v: Partial<TaskInput> = {};
  if (b.title !== undefined || !partial) { const t = str(b.title, 300); if (!t) return { error: "Give the task a title" }; v.title = t; }
  if (b.description !== undefined) v.description = str(b.description, 10000) || null;
  if (b.stage !== undefined) v.stage = str(b.stage, 40);
  if (b.priority !== undefined) { if (!PRIORITIES.includes(b.priority as never)) return { error: "Unknown priority" }; v.priority = b.priority as TaskInput["priority"]; }
  if (b.assigneeId !== undefined) { if (b.assigneeId && !activeUser(b.assigneeId)) return { error: "That teammate isn't available" }; v.assigneeId = b.assigneeId ? String(b.assigneeId) : null; }
  if (b.dueDate !== undefined) { const x = date(b.dueDate); if (x === undefined) return { error: "Due date must be a date" }; v.dueDate = x; }
  if (b.repeat !== undefined) { if (!validRepeat(b.repeat)) return { error: "Repeat must be none, daily, weekdays, weekly, monthly or chosen days of the week" }; v.repeat = b.repeat as TaskInput["repeat"]; }
  if (b.checklist !== undefined) {
    if (!Array.isArray(b.checklist)) return { error: "Checklist must be a list" };
    v.checklist = b.checklist.slice(0, 50).map((c) => ({ text: str((c as { text?: unknown })?.text, 300) ?? "", done: !!(c as { done?: unknown })?.done })).filter((c) => c.text);
  }
  if (b.remindAt !== undefined) {
    if (!b.remindAt) v.remindAt = null;
    else { const t = Date.parse(String(b.remindAt)); if (!Number.isFinite(t)) return { error: "Reminder must be a date and time" }; v.remindAt = new Date(t).toISOString(); }
  }
  if (b.clientHidden !== undefined) v.clientHidden = !!b.clientHidden;
  if (b.service !== undefined) {
    if (b.service && !getServices().some((s) => s.id === b.service)) return { error: "Pick one of your services (Project settings → Services)" };
    v.service = b.service ? String(b.service) : null;
  }
  if (b.position !== undefined) { const p = Number(b.position); if (!Number.isFinite(p)) return { error: "Bad position" }; v.position = p; }
  return { value: v };
}
