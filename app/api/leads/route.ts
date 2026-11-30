import { manualLead } from "@/lib/manual-lead";
import { linkSocialSource } from "@/lib/social-link";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { fireConversions } from "@/lib/conversions";
import { leadAudience, notify } from "@/lib/notifications";
import { emailTeam } from "@/lib/notify";
import { autoAssign } from "@/lib/assign";
import { applyFieldRules } from "@/lib/field-rules";
import { cleanExtras, cleanLabel } from "@/lib/lead-contacts";
import { cleanTags } from "@/lib/tags";
import { routeBranch } from "@/lib/branches";
import { oneOpenLeadOn, openLeadForPhone } from "@/lib/one-open-lead";

const str = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const TRACKING = ["utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm", "formName", "landingPage", "referrer"] as const;

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json();
  if (typeof body.name !== "string" || !body.name.trim()) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }
  // One open lead per phone number (CRM settings → Fields & rules): no second open lead, even when forced
  if (oneOpenLeadOn()) {
    const open = openLeadForPhone(typeof body.phone === "string" ? body.phone : null);
    if (open) {
      const mine = canSeeLead(auth.user, open);
      return NextResponse.json({ error: `This number already has an open lead${mine ? `: ${open.name}` : ""}. Add to that lead, or close it first.`,
        duplicates: mine ? [{ id: open.id, name: open.name, phone: open.phone, email: open.email }] : [], blocked: true }, { status: 409 });
    }
  }
  // Warn before creating a second lead for the same person (client re-sends with force:true to override)
  if (!body.force) {
    const dups = db.lead.findDuplicates(body.phone, body.email).filter((l) => canSeeLead(auth.user, l));
    if (dups.length) return NextResponse.json({ error: "A lead with this phone or email already exists", duplicates: dups.slice(0, 3).map((l) => ({ id: l.id, name: l.name, phone: l.phone, email: l.email })) }, { status: 409 });
  }
  const stageId = typeof body.stageId === "string" && db.stage.findById(body.stageId) ? body.stageId : db.stage.first()?.id ?? "new";
  const assignedTo = typeof body.assignedTo === "string" && db.user.findById(body.assignedTo)?.active ? body.assignedTo : null;
  let lead = manualLead.create(auth.user.id, {
    name: body.name.trim().slice(0, 120),
    company: str(body.company, 120),
    value: Math.max(0, Number(body.value) || 0),
    phone: str(body.phone, 40),
    email: str(body.email, 120),
    source: typeof body.source === "string" && body.source ? body.source.slice(0, 30) : "manual",
    stageId,
    assignedTo,
    ...Object.fromEntries(TRACKING.map((k) => [k, str(body[k], 300)])),
  });
  // Everything else the form can fill in
  const extraPhones = cleanExtras(body.extraPhones, "phone", lead.phone);
  const extraEmails = cleanExtras(body.extraEmails, "email", lead.email);
  const tags = cleanTags(body.tags);
  const follow = typeof body.nextFollowUpAt === "string" && !isNaN(Date.parse(body.nextFollowUpAt)) ? new Date(body.nextFollowUpAt).toISOString() : null;
  const more = {
    ...(cleanLabel(body.phoneLabel) && { phoneLabel: cleanLabel(body.phoneLabel)! }),
    ...(cleanLabel(body.emailLabel) && { emailLabel: cleanLabel(body.emailLabel)! }),
    ...(extraPhones.length && { extraPhones: JSON.stringify(extraPhones) }),
    ...(extraEmails.length && { extraEmails: JSON.stringify(extraEmails) }),
    ...(tags.length && { tags: JSON.stringify(tags) }),
    ...(follow && { nextFollowUpAt: follow }),
    ...Object.fromEntries((["address", "city", "state", "zip"] as const).flatMap((k) => (str(body[k], k === "address" ? 300 : 80) ? [[k, str(body[k], k === "address" ? 300 : 80)]] : []))),
  };
  if (Object.keys(more).length) lead = db.lead.update(lead.id, more) ?? lead;
  // A PIN typed on the form decides the branch (and who in that branch gets the lead)
  if ((more as { zip?: string }).zip && !lead.branchId) lead = routeBranch(lead, { by: auth.user.id });
  const country = str(body.country, 80);
  if (country) { db.lead.fillContact(lead.id, { country }); lead = db.lead.findById(lead.id) ?? lead; }
  const note = str(body.note, 5000);
  if (note) db.leadNote.add(lead.id, auth.user.id, note);
  if (follow) db.leadNote.add(lead.id, auth.user.id, `Follow-up set for ${new Date(follow).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST`, "system");
  // Custom-field values: keep only fields the business has defined
  if (body.custom && typeof body.custom === "object" && !Array.isArray(body.custom)) {
    const allowed = new Set(db.customField.findAll().map((f) => f.key));
    const values = Object.fromEntries(Object.entries(body.custom as Record<string, unknown>).filter(([k]) => allowed.has(k)));
    if (Object.keys(values).length) lead = db.lead.setCustom(lead.id, values) ?? lead;
  }
  lead = autoAssign(applyFieldRules(lead), auth.user.id);
  // Social inbox → Create lead: link the chat / comment it came from in the same step (the new owner may be someone else)
  if (typeof body.linkConversationId === "string" || typeof body.linkCommentId === "string") linkSocialSource(auth.user, lead.id, body.linkConversationId, body.linkCommentId);
  fireConversions(lead).catch((e) => console.warn("[conversions]", e));
  notify(leadAudience(lead), { kind: lead.assignedTo ? "assigned" : "lead", title: lead.assignedTo ? "New lead assigned to you" : "New lead", body: `${lead.name}${lead.company ? ` · ${lead.company}` : ""}`, url: `/crm/leads/${lead.id}` }, auth.user.id);
  emailTeam("lead", { subject: `New lead: ${lead.name}`, lines: [`New lead: ${lead.name}`, ...(lead.phone ? [`Phone: ${lead.phone}`] : []), ...(lead.email ? [`Email: ${lead.email}`] : [])], path: `/crm/leads/${lead.id}` });
  return NextResponse.json(lead, { status: 201 });
}
