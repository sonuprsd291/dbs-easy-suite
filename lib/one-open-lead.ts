/**
 * "One open lead per phone number" (CRM settings → Fields & rules). When it's on, a new enquiry from a number that
 * already has an open lead (not in a won or lost stage) goes onto that lead instead of creating a second one.
 */
import { featureOn } from "@/lib/features";
import db, { type FullLead } from "@/lib/db";
import { leadHasOpenWork } from "@/lib/packs/hooks";

export const oneOpenLeadOn = () => featureOn("oneOpenLead");

/** Won or lost: the conversation with this customer is over */
export function isClosed(lead: FullLead): boolean {
  const t = db.stage.findById(lead.stageId)?.type;
  return (t === "won" || t === "lost") && !leadHasOpenWork(lead.id);
}

export function openLeadForPhone(phone: string | null | undefined): FullLead | null {
  if (!phone || phone.replace(/\D/g, "").length < 7) return null;
  const closed = new Set(db.stage.findMany().filter((s) => s.type === "won" || s.type === "lost").map((s) => s.id));
  return db.lead.findDuplicates(phone).filter((l) => !closed.has(l.stageId) || leadHasOpenWork(l.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** Fold a repeat enquiry into the open lead: fill what's empty, keep a note of what they asked this time. */
export function mergeEnquiry(lead: FullLead, data: Record<string, unknown>, via: string): FullLead {
  const fill: Record<string, unknown> = {};
  for (const k of ["email", "company", "address", "city", "state", "zip", "country"]) if (!lead[k as keyof FullLead] && data[k]) fill[k] = data[k];
  const upd = Object.keys(fill).length ? db.lead.update(lead.id, fill as never) ?? lead : lead;
  const msg = [data.notes, data.formName].filter((x) => typeof x === "string" && x.trim()).join(" · ");
  db.leadNote.add(lead.id, null, `Enquired again via ${via}${msg ? `: ${String(msg).slice(0, 300)}` : ""}`, "system");
  return upd;
}
