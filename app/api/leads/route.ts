import { manualLead } from "@/lib/manual-lead";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { fireConversions } from "@/lib/conversions";
import { leadAudience, notify } from "@/lib/notifications";
import { emailTeam } from "@/lib/notify";
import { autoAssign } from "@/lib/assign";
import { applyFieldRules } from "@/lib/field-rules";

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json();
  if (typeof body.name !== "string" || !body.name.trim()) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }
  // Warn before creating a second lead for the same person (client re-sends with force:true to override)
  if (!body.force) {
    const dups = db.lead.findDuplicates(body.phone, body.email).filter((l) => canSeeLead(auth.user, l));
    if (dups.length) return NextResponse.json({ error: "A lead with this phone or email already exists", duplicates: dups.slice(0, 3).map((l) => ({ id: l.id, name: l.name, phone: l.phone, email: l.email })) }, { status: 409 });
  }
  let lead = manualLead.create(auth.user.id, {
    name: body.name,
    company: body.company,
    value: body.value ?? 0,
    phone: body.phone,
    email: body.email,
    source: body.source ?? "manual",
    stageId: body.stageId ?? db.stage.first()?.id ?? "new",
    assignedTo: typeof body.assignedTo === "string" && db.user.findById(body.assignedTo)?.active ? body.assignedTo : null,
  });
  // Custom-field values: keep only fields the business has defined
  if (body.custom && typeof body.custom === "object" && !Array.isArray(body.custom)) {
    const allowed = new Set(db.customField.findAll().map((f) => f.key));
    const values = Object.fromEntries(Object.entries(body.custom as Record<string, unknown>).filter(([k]) => allowed.has(k)));
    if (Object.keys(values).length) lead = db.lead.setCustom(lead.id, values) ?? lead;
  }
  lead = autoAssign(applyFieldRules(lead), auth.user.id);
  fireConversions(lead).catch((e) => console.warn("[conversions]", e));
  notify(leadAudience(lead), { kind: lead.assignedTo ? "assigned" : "lead", title: lead.assignedTo ? "New lead assigned to you" : "New lead", body: `${lead.name}${lead.company ? ` · ${lead.company}` : ""}`, url: `/crm/leads/${lead.id}` }, auth.user.id);
  emailTeam("lead", { subject: `New lead: ${lead.name}`, lines: [`New lead: ${lead.name}`, ...(lead.phone ? [`Phone: ${lead.phone}`] : []), ...(lead.email ? [`Email: ${lead.email}`] : [])], path: `/crm/leads/${lead.id}` });
  return NextResponse.json(lead, { status: 201 });
}
