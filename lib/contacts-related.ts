/**
 * What a person or business has across the suite: deals (CRM), quotes and invoices (Billing), projects.
 * Each part only for apps the viewer has, and only records they may see.
 */
import db, { getDb, type FullLead, type PublicUser } from "@/lib/db";
import { canSeeContact, canSeeLead } from "@/lib/access";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { canSeeInvoice } from "@/lib/invoice-api";
import { listProjects } from "@/lib/projects-db";

type InvRow = { id: string; type: string; number: string; status: string; issueDate: string; dueDate: string | null; total: number; paid: number; leadId: string | null; createdBy: string | null; contactId: string | null };

const has = (u: PublicUser, m: string) => enabledModules().includes(m as never) && userHasApp(u, m);

function deals(u: PublicUser, leads: FullLead[]) {
  const stages = new Map(db.stage.findMany().map((s) => [s.id, s]));
  return leads.filter((l) => canSeeLead(u, l)).map((l) => ({ id: l.id, name: l.name, value: l.value, source: l.source, createdAt: l.createdAt,
    stage: stages.get(l.stageId)?.name ?? l.stageId, stageColor: stages.get(l.stageId)?.color ?? "#999", stageType: stages.get(l.stageId)?.type ?? "open" }));
}

function invoices(u: PublicUser, where: string, args: string[]) {
  if (!has(u, "invoice")) return null;
  const rows = getDb().prepare(`SELECT id, type, number, status, issueDate, dueDate, total, paid, leadId, createdBy, contactId FROM Invoice WHERE ${where} ORDER BY issueDate DESC, createdAt DESC LIMIT 200`).all(...args) as InvRow[];
  const list = rows.filter((r) => canSeeInvoice(u, r)).map(({ leadId: _l, createdBy: _c, ...r }) => r);
  const inv = list.filter((r) => r.type === "invoice" && r.status !== "void" && r.status !== "draft");
  return { list, billed: inv.reduce((s, r) => s + r.total, 0), due: inv.reduce((s, r) => s + Math.max(0, r.total - r.paid), 0) };
}

function projects(u: PublicUser, contactIds: string[]) {
  if (!has(u, "projects")) return null;
  return contactIds.flatMap((id) => listProjects(u, { contactId: id })).map((p) => ({ id: p.id, name: p.name, status: p.status, dueDate: p.dueDate, taskCount: p.taskCount, doneCount: p.doneCount }));
}

function conversationFor(leadIds: string[]) {
  if (!leadIds.length) return null;
  const r = getDb().prepare(`SELECT id FROM Conversation WHERE leadId IN (${leadIds.map(() => "?").join(",")}) ORDER BY lastMsgAt DESC LIMIT 1`).get(...leadIds) as { id: string } | undefined;
  return r?.id ?? null;
}

export function personRelated(u: PublicUser, contactId: string) {
  const leads = deals(u, db.contact.linkedLeads(contactId));
  return {
    deals: has(u, "crm") ? leads : null,
    invoices: invoices(u, "contactId = ?", [contactId]),
    projects: projects(u, [contactId]),
    conversationId: has(u, "crm") ? conversationFor(leads.map((l) => l.id)) : null,
  };
}

export function companyRelated(u: PublicUser, companyId: string) {
  const people = db.company.contacts(companyId).filter((c) => canSeeContact(u, c));
  const ids = people.map((p) => p.id);
  const leads = deals(u, ids.flatMap((id) => db.contact.linkedLeads(id)));
  return {
    people: people.map((p) => ({ id: p.id, name: p.name, jobTitle: p.jobTitle ?? null, phone: p.phone, email: p.email, labels: p.labels })),
    deals: has(u, "crm") ? leads : null,
    invoices: invoices(u, `companyId = ?${ids.length ? ` OR contactId IN (${ids.map(() => "?").join(",")})` : ""}`, [companyId, ...ids]),
    projects: projects(u, ids),
  };
}

/** Active team members, for "Owner" pickers and names */
export const teamList = () => db.user.findAll().filter((u) => u.active).map((u) => ({ id: u.id, name: u.name }));
export const userOk = (id: string) => db.user.findAll().some((u) => u.id === id && u.active);
