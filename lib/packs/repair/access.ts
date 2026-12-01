/**
 * Repair Service pack: who can do what.
 * - Admins and CRM Managers: every job.
 * - Technicians: only jobs given to them; they update the work (diagnosis, parts, status), not the customer or price owner.
 * - Sales: jobs on leads they can see (their own leads).
 */
import db, { parseAppRoles, type AppRoles } from "@/lib/db";
import { canAssignTo } from "@/lib/access";
import { userBranchIds } from "@/lib/branches";
import { canSeeLead, seesAllLeads } from "@/lib/access";
import type { RepairJob } from "./shared";

type Who = { id: string; role: string; appRoles?: AppRoles | string | null };
export type RepairRole = "manager" | "technician" | "sales";

export function repairRole(u: Who): RepairRole {
  if (u.role === "admin" || seesAllLeads(u)) return "manager";
  const r = typeof u.appRoles === "object" && u.appRoles ? u.appRoles : parseAppRoles(u.appRoles as string | null | undefined);
  return r.crm === "technician" ? "technician" : "sales";
}

/** `seen` remembers each lead's answer, for checking many jobs at once (one lookup per customer, not per job). */
export function canSeeJob(u: Who, job: Pick<RepairJob, "technicianId" | "leadId">, seen?: Map<string, boolean>): boolean {
  const role = repairRole(u);
  if (role === "manager" || job.technicianId === u.id) return true; // anyone given the job can open it
  if (role === "technician") return false;
  const hit = seen?.get(job.leadId);
  if (hit !== undefined) return hit;
  const ok = canSeeLead(u, db.lead.findById(job.leadId));
  seen?.set(job.leadId, ok);
  return ok;
}

/** Fields a technician may change on their own jobs */
export const TECH_FIELDS = ["status", "diagnosis", "parts", "accessories", "condition", "serial", "work", "power", "liquid", "physical"] as const;

/** People who can be given repair work: Technicians, plus branch managers, managers and admins who fix things too. */
export function technicians(forUser?: Parameters<typeof canAssignTo>[0]) {
  // A branch manager picks from the people in their own branches, plus technicians not tied to any branch
  return db.user.findAll().filter((u) => !forUser || canAssignTo(forUser, u.id) || !userBranchIds(u.id).length).filter((u) => u.active).map((u) => ({ u, roles: parseAppRoles(u.appRoles) }))
    .filter(({ u, roles }) => roles.crm === "technician" || roles.crm === "branch" || u.role === "admin" || roles.crm === "manager")
    .map(({ u, roles }) => ({ id: u.id, name: u.name, technician: roles.crm === "technician", role: roles.crm === "branch" ? "branch manager" : roles.crm === "technician" ? "" : "manager" }));
}
