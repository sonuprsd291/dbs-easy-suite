import { manualLead } from "@/lib/manual-lead";
import { cleanExtras, cleanLabel } from "@/lib/lead-contacts";
import { announceWin } from "@/lib/game";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { visibleLead } from "@/lib/access";
import { requireAdmin, requireUser } from "@/lib/auth";
import { fireStageConversions } from "@/lib/conversions";
import { notify } from "@/lib/notifications";
import { cleanTags } from "@/lib/tags";
import { getBranch, listBranches, routeBranch } from "@/lib/branches";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const lead = visibleLead(auth.user, id);
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  return NextResponse.json(lead);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const body = await req.json();
  const before = visibleLead(auth.user, id);
  if (!before) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  // assignedTo: a user id, or null/"" to unassign
  let assignee: string | null = null;
  if (body.assignedTo) {
    const u = db.user.findById(String(body.assignedTo));
    if (!u || !u.active) return NextResponse.json({ error: "That teammate isn't available" }, { status: 400 });
    assignee = u.id;
  }
  const lead = manualLead.update(auth.user.id, id, {
    ...(body.stageId !== undefined && { stageId: body.stageId }),
    ...(body.name !== undefined && { name: body.name }),
    ...(body.company !== undefined && { company: body.company }),
    ...(body.value !== undefined && { value: body.value }),
    ...(body.phone !== undefined && { phone: body.phone }),
    ...(body.email !== undefined && { email: body.email }),
    ...Object.fromEntries((["address", "city", "state", "zip"] as const).filter((k) => body[k] !== undefined).map((k) => [k, typeof body[k] === "string" && body[k].trim() ? body[k].trim().slice(0, k === "address" ? 300 : 80) : null])),
    ...(body.phoneLabel !== undefined && { phoneLabel: cleanLabel(body.phoneLabel) ?? null }),
    ...(body.emailLabel !== undefined && { emailLabel: cleanLabel(body.emailLabel) ?? null }),
    ...(body.extraPhones !== undefined && { extraPhones: (() => { const l = cleanExtras(body.extraPhones, "phone", body.phone !== undefined ? body.phone : before.phone); return l.length ? JSON.stringify(l) : null; })() }),
    ...(body.extraEmails !== undefined && { extraEmails: (() => { const l = cleanExtras(body.extraEmails, "email", body.email !== undefined ? body.email : before.email); return l.length ? JSON.stringify(l) : null; })() }),
    ...(body.assignedTo !== undefined && { assignedTo: assignee }),
    ...(body.nextFollowUpAt !== undefined && { followUpRemindedAt: null, nextFollowUpAt: body.nextFollowUpAt && !isNaN(Date.parse(body.nextFollowUpAt)) ? new Date(body.nextFollowUpAt).toISOString() : null }),
    ...(body.tags !== undefined && { tags: cleanTags(body.tags).length ? JSON.stringify(cleanTags(body.tags)) : null }),
    ...(body.lostReason !== undefined && { lostReason: typeof body.lostReason === "string" && body.lostReason.trim() ? body.lostReason.trim().slice(0, 200) : null }),
  });
  // Moving out of a Lost stage clears the reason
  if (lead.stageId !== before.stageId && body.lostReason === undefined && before.lostReason && db.stage.findById(before.stageId)?.type === "lost") db.lead.update(id, { lostReason: null });
  if (body.nextFollowUpAt !== undefined && lead.nextFollowUpAt !== before.nextFollowUpAt) {
    db.leadNote.add(id, auth.user.id, lead.nextFollowUpAt ? `Follow-up set for ${new Date(lead.nextFollowUpAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST"}` : "Follow-up cleared", "system");
  }
  // Branch: picked by hand, or follows a changed PIN code; either way the branch's team takes over
  if (body.branchId !== undefined && (body.branchId || null) !== (before.branchId ?? null)) {
    if (body.branchId && !getBranch(String(body.branchId))) return NextResponse.json({ error: "Unknown branch" }, { status: 400 });
    routeBranch(db.lead.findById(id)!, { branchId: body.branchId ? String(body.branchId) : null, by: auth.user.id });
  } else if (body.zip !== undefined && (lead.zip ?? null) !== (before.zip ?? null)) {
    routeBranch(db.lead.findById(id)!, { by: auth.user.id });
  }
  // Custom field values: { custom: { key: value } } — only keys defined in Settings
  if (body.custom && typeof body.custom === "object") {
    const allowed = new Set(db.customField.findAll().map((f) => f.key));
    const values = Object.fromEntries(Object.entries(body.custom as Record<string, unknown>).filter(([k]) => allowed.has(k)));
    if (Object.keys(values).length) {
      const upd = db.lead.setCustom(id, values);
      // A field that decides the branch (e.g. device = Printer) changed: route again
      if (upd?.zip && listBranches().some((b) => b.onlyField && b.onlyField in values)) routeBranch(upd, { by: auth.user.id });
    }
  }

  if (body.assignedTo !== undefined && lead.assignedTo !== before.assignedTo) {
    const who = assignee ? db.user.findById(assignee)?.name ?? "teammate" : null;
    db.leadNote.add(id, auth.user.id, who ? (assignee === auth.user.id ? "Took this lead" : `Assigned to ${who}`) : "Unassigned", "system");
    if (assignee) notify([assignee], { kind: "assigned", title: "Lead assigned to you", body: `${lead.name}${lead.company ? ` · ${lead.company}` : ""}`, url: `/crm/leads/${id}` }, auth.user.id);
  }

  // Stage moved → send Qualified / Converted to Meta + Google (in the background)
  if (lead.stageId !== before.stageId) {
    const from = db.stage.findById(before.stageId)?.name ?? before.stageId;
    const to = db.stage.findById(lead.stageId)?.name ?? lead.stageId;
    db.leadNote.add(id, auth.user.id, `Moved from ${from} to ${to}`, "system");
    fireStageConversions(lead).catch((e) => console.warn("[conversions]", e));
    // Streaks, points and the team shout-out when a deal closes
    db.activity.add(auth.user.id, "stage", id);
    if (db.stage.findById(lead.stageId)?.type === "won" && db.stage.findById(before.stageId)?.type !== "won") {
      db.activity.add(lead.assignedTo ?? auth.user.id, "win", id, lead.value ?? 0);
      const winner = db.user.findById(lead.assignedTo ?? auth.user.id);
      if (winner) announceWin({ id: auth.user.id, name: winner.name }, { id, name: lead.name, value: lead.value }).catch(() => {});
    }
  }
  return NextResponse.json(db.lead.findById(id) ?? lead);
}

// Deleting leads is admin-only
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  audit(auth.user.id, "lead.delete", db.lead.findById(id)?.name ?? id);
  db.lead.delete(id);
  return NextResponse.json({ ok: true });
}
