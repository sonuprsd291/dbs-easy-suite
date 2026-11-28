/**
 * Repair Service pack: who can do what.
 * - Admins and CRM Managers: every job.
 * - Technicians: only jobs given to them; they update the work (diagnosis, parts, status), not the customer or price owner.
 * - Sales: jobs on leads they can see (their own leads).
 */
import db, { parseAppRoles, type AppRoles } from "@/lib/db";
import { canSeeLead, seesAllLeads } from "@/lib/access";
import type { RepairJob } from "./shared";

type Who = { id: string; role: string; appRoles?: AppRoles | string | null };
export type RepairRole = "manager" | "technician" | "sales";

export function repairRole(u: Who): RepairRole {
  if (u.role === "admin" || seesAllLeads(u)) return "manager";
  const r = typeof u.appRoles === "object" && u.appRoles ? u.appRoles : parseAppRoles(u.appRoles as string | null | undefined);
  return r.crm === "technician" ? "technician" : "sales";
}

export function canSeeJob(u: Who, job: Pick<RepairJob, "technicianId" | "leadId">): boolean {
  const role = repairRole(u);
  if (role === "manager") return true;
  if (role === "technician") return job.technicianId === u.id;
  return canSeeLead(u, db.lead.findById(job.leadId));
}

/** Fields a technician may change on their own jobs */
export const TECH_FIELDS = ["status", "diagnosis", "parts", "accessories", "condition", "serial", "work", "power", "liquid", "physical", "photoId"] as const;

/** People who can be given repair work: active users in the CRM marked Technician, plus managers/admins who fix things too. */
export function technicians() {
  return db.user.findAll().filter((u) => u.active).map((u) => ({ u, roles: parseAppRoles(u.appRoles) }))
    .filter(({ u, roles }) => roles.crm === "technician" || u.role === "admin" || roles.crm === "manager")
    .map(({ u, roles }) => ({ id: u.id, name: u.name, technician: roles.crm === "technician" }));
}
