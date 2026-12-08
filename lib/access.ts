import { featureOn } from "@/lib/features";
import db, { parseAppRoles, type AppRoles, type FullLead } from "@/lib/db";
import { branchSettings, userBranchIds } from "@/lib/branches";

/** Admins and CRM Managers see every lead; CRM Sales see only the leads assigned to them. */
type Who = { id: string; role: string; appRoles?: AppRoles | string | null };

export function seesAllLeads(user: { role: string; appRoles?: AppRoles | string | null }): boolean {
  if (user.role === "admin") return true;
  const r = typeof user.appRoles === "object" && user.appRoles ? user.appRoles : parseAppRoles(user.appRoles as string | null | undefined);
  return r.crm === "manager";
}

const crmRole = (user: Who) => (typeof user.appRoles === "object" && user.appRoles ? user.appRoles : parseAppRoles(user.appRoles as string | null | undefined)).crm;

/** Branch managers see every lead in the branches they belong to (Settings → Branches). */
export const isBranchManager = (user: Who) => user.role !== "admin" && crmRole(user) === "branch" && featureOn("branches");

/** Branch managers hand leads only to people in their own branches (or keep them). Admins and see-all roles: anyone. */
export function canAssignTo(user: Who, assigneeId: string): boolean {
  if (!isBranchManager(user) || assigneeId === user.id) return true;
  const mine = new Set(userBranchIds(user.id));
  return userBranchIds(assigneeId).some((b) => mine.has(b));
}

/** Extra owners of a lead (only while "More than one owner per lead" is on) */
export function coOwnersOf(lead: { coOwners?: string | null } | null | undefined): string[] {
  if (!lead?.coOwners || !featureOn("multiOwner")) return [];
  try { const a = JSON.parse(lead.coOwners); return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}
/** The main owner or one of the extra owners */
export const ownsLead = (userId: string, lead: { assignedTo: string | null; coOwners?: string | null }) => lead.assignedTo === userId || coOwnersOf(lead).includes(userId);

export function canSeeLead(user: Who, lead: { assignedTo: string | null; branchId?: string | null; coOwners?: string | null } | null | undefined): boolean {
  if (!lead) return false;
  if (seesAllLeads(user) || ownsLead(user.id, lead)) return true;
  if (!lead.branchId || !userBranchIds(user.id).includes(lead.branchId)) return false;
  // Branch managers see all their branches' leads; in whole-branch mode everyone in the branch sees its unowned leads
  return isBranchManager(user) || (!lead.assignedTo && branchSettings().owner === "branch");
}

/** Chats: admins see every chat (including ones not linked to a lead yet); members only chats on leads assigned to them. */
export function canSeeConversation(user: Who, conv: { channel?: string | null; lead: { assignedTo: string | null; branchId?: string | null; coOwners?: string | null } | null } | null | undefined): boolean {
  // Instagram / Messenger chats are handled by the whole team (Social inbox)
  return !!conv && (conv.channel === "instagram" || conv.channel === "messenger" || seesAllLeads(user) || canSeeLead(user, conv.lead));
}

/** The lead if this user may see it, otherwise null (callers answer 404 so ids can't be probed). */
export function visibleLead(user: Who, id: string | null | undefined): FullLead | null {
  if (!id) return null;
  const lead = db.lead.findById(id);
  return lead && canSeeLead(user, lead) ? lead : null;
}

/** A task is visible if it belongs to a lead the user can see, or is a lead-less task they own or created. */
export function canSeeTask(user: Who, t: { leadId: string | null; assigneeId: string | null; createdBy?: string | null }): boolean {
  if (seesAllLeads(user)) return true;
  if (t.leadId) return !!visibleLead(user, t.leadId);
  return t.assigneeId === user.id || t.createdBy === user.id;
}

/** Shared contact and company permissions for lookups and duplicate matches. */
export function canSeeContact(user: Who, contact: { id: string; createdBy: string | null }): boolean {
  return seesAllLeads(user) || contact.createdBy === user.id || db.contact.linkedLeads(contact.id).some((lead) => canSeeLead(user, lead));
}

export function canSeeCompany(user: Who, id: string): boolean {
  return seesAllLeads(user) || db.company.contacts(id).some((contact) => canSeeContact(user, contact));
}
