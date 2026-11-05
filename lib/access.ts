import db, { type FullLead } from "@/lib/db";

/** Admins see every lead; team members see only the leads assigned to them. */
type Who = { id: string; role: string };

export function canSeeLead(user: Who, lead: { assignedTo: string | null } | null | undefined): boolean {
  return !!lead && (user.role === "admin" || lead.assignedTo === user.id);
}

/** Chats: admins see every chat (including ones not linked to a lead yet); members only chats on leads assigned to them. */
export function canSeeConversation(user: Who, conv: { lead: { assignedTo: string | null } | null } | null | undefined): boolean {
  return !!conv && (user.role === "admin" || canSeeLead(user, conv.lead));
}

/** The lead if this user may see it, otherwise null (callers answer 404 so ids can't be probed). */
export function visibleLead(user: Who, id: string | null | undefined): FullLead | null {
  if (!id) return null;
  const lead = db.lead.findById(id);
  return lead && canSeeLead(user, lead) ? lead : null;
}

/** A task is visible if it belongs to a lead the user can see, or is a lead-less task they own or created. */
export function canSeeTask(user: Who, t: { leadId: string | null; assigneeId: string | null; createdBy?: string | null }): boolean {
  if (user.role === "admin") return true;
  if (t.leadId) return !!visibleLead(user, t.leadId);
  return t.assigneeId === user.id || t.createdBy === user.id;
}
