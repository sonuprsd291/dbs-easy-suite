import { appsForUser, userHasApp } from "@/lib/apps";
import { visibleLead } from "@/lib/access";
import type { PublicUser } from "@/lib/db";
import { canSeeInvoice } from "@/lib/invoice-api";
import { getInvoice } from "@/lib/invoice-db";
import { visibleProject, visibleTask } from "@/lib/projects-api";
import type { ChatRecord } from "@/lib/team-chat-types";

export function canUseTeamChat(user: PublicUser, modules: readonly string[]) {
  return appsForUser(modules, user).length > 0;
}

/** Resolve names and links on each read under the recipient's current permissions. */
export function chatRecordLink(user: PublicUser, modules: readonly string[], record: ChatRecord) {
  const app = record.kind === "lead" ? "crm" : record.kind === "invoice" ? "invoice" : "projects";
  if (!modules.includes(app) || !userHasApp(user, app)) return null;
  const id = encodeURIComponent(record.id);
  if (record.kind === "lead") {
    const lead = visibleLead(user, record.id);
    return lead ? { href: `/crm/leads/${id}`, label: lead.name } : null;
  }
  if (record.kind === "project") {
    const project = visibleProject(user, record.id);
    return project ? { href: `/projects/p/${id}`, label: project.name } : null;
  }
  if (record.kind === "project-task") {
    const entry = visibleTask(user, record.id);
    if (!entry?.project || !visibleProject(user, entry.project.id)) return null;
    return { href: `/projects/p/${encodeURIComponent(entry.project.id)}?task=${id}`, label: entry.task.title };
  }
  const invoice = getInvoice(record.id);
  return invoice && canSeeInvoice(user, invoice) ? { href: `/invoicing/invoices/${id}`, label: invoice.number } : null;
}
