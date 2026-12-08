import { manualLead } from "@/lib/manual-lead";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { canAssignTo, visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { fireStageConversions } from "@/lib/conversions";
import { notify } from "@/lib/notifications";

const MAX = 500;

/**
 * Bulk actions on leads.
 *   { ids, action: "update", stageId?, assignedTo? }   (assignedTo: user id, or null to unassign)
 *   { ids, action: "delete" }                          (admin only)
 */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? [...new Set<string>(body.ids.map(String))] : [];
  if (!ids.length) return NextResponse.json({ error: "Select at least one lead" }, { status: 400 });
  if (ids.length > MAX) return NextResponse.json({ error: `Select at most ${MAX} leads at a time` }, { status: 400 });

  if (body.action === "delete") {
    if (auth.user.role !== "admin") return NextResponse.json({ error: "Only admins can delete leads" }, { status: 403 });
    let n = 0;
    for (const id of ids) if (db.lead.findById(id)) { db.lead.delete(id); n++; }
    audit(auth.user.id, "lead.bulk_delete", `${n} leads`);
    return NextResponse.json({ ok: true, deleted: n });
  }

  if (body.action !== "update") return NextResponse.json({ error: "Unknown action" }, { status: 400 });

  const hasStage = body.stageId !== undefined && body.stageId !== null && body.stageId !== "";
  const hasAssign = body.assignedTo !== undefined;
  if (!hasStage && !hasAssign) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });

  const stage = hasStage ? db.stage.findById(String(body.stageId)) : null;
  if (hasStage && !stage) return NextResponse.json({ error: "That stage doesn't exist" }, { status: 400 });
  let assignee: string | null = null;
  let assigneeName = "";
  if (hasAssign && body.assignedTo) {
    const u = db.user.findById(String(body.assignedTo));
    if (!u || !u.active) return NextResponse.json({ error: "That teammate isn't available" }, { status: 400 });
    if (!canAssignTo(auth.user, u.id)) return NextResponse.json({ error: `${u.name} isn't in your branches` }, { status: 403 });
    assignee = u.id; assigneeName = u.name;
  }

  let updated = 0;
  const newlyAssigned: string[] = [];
  for (const id of ids) {
    const before = visibleLead(auth.user, id);
    if (!before) continue;
    const lead = manualLead.update(auth.user.id, id, {
      ...(stage && { stageId: stage.id }),
      ...(hasAssign && { assignedTo: assignee }),
    });
    updated++;
    if (hasAssign && lead.assignedTo !== before.assignedTo) {
      db.leadNote.add(id, auth.user.id, assignee ? (assignee === auth.user.id ? "Took this lead" : `Assigned to ${assigneeName}`) : "Unassigned", "system");
      if (assignee) newlyAssigned.push(lead.name);
    }
    if (stage && lead.stageId !== before.stageId) {
      const from = db.stage.findById(before.stageId)?.name ?? before.stageId;
      db.leadNote.add(id, auth.user.id, `Moved from ${from} to ${stage.name}`, "system");
      fireStageConversions(lead).catch((e) => console.warn("[conversions]", e));
    }
  }
  // One notification for the whole batch, not one per lead
  if (assignee && newlyAssigned.length) {
    notify([assignee], {
      kind: "assigned",
      title: newlyAssigned.length === 1 ? "Lead assigned to you" : `${newlyAssigned.length} leads assigned to you`,
      body: newlyAssigned.slice(0, 3).join(", ") + (newlyAssigned.length > 3 ? "…" : ""),
      url: "/",
    }, auth.user.id);
  }
  return NextResponse.json({ ok: true, updated });
}
