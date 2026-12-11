import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { visibleLead } from "@/lib/access";
import { repairDb } from "@/lib/packs/repair/db";
import { canSeeJob, repairRole, technicians } from "@/lib/packs/repair/access";
import { afterChange, cleanJobInput, toView } from "@/lib/packs/repair/service";
import { repairSettings } from "@/lib/packs/repair/settings";
import { openStatuses as openOf, deviceName } from "@/lib/packs/repair/shared";

/** Repair jobs this person may see. ?leadId= one lead's devices; ?status=open|all|<status>; ?tech=<id>|me; ?q= search. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const u = auth.user, sp = req.nextUrl.searchParams;
  const leadId = sp.get("leadId") ?? undefined;
  if (leadId && repairRole(u) !== "technician" && !visibleLead(u, leadId)) return NextResponse.json({ jobs: [] });
  const st = sp.get("status") ?? (leadId ? "all" : "open");
  const tech = sp.get("tech") === "me" ? u.id : sp.get("tech") || undefined;
  const role = repairRole(u);
  const jobs = repairDb.list({
    leadId, status: st === "all" ? undefined : st === "open" ? openOf(repairSettings().statuses) : [st],
    technicianId: role === "technician" ? u.id : tech,
  }).filter((j) => canSeeJob(u, j));
  let views = jobs.map((j) => toView(j, u));
  const q = (sp.get("q") ?? "").trim().toLowerCase();
  if (q) views = views.filter((j) => [j.code, deviceName(j), j.serial, j.issue, j.customer?.name, j.customer?.phone, j.customer?.company].some((x) => x?.toLowerCase().includes(q)));
  return NextResponse.json({ jobs: views.slice(0, 500), role, technicians: role === "technician" ? [] : technicians(auth.user) });
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const u = auth.user;
  if (repairRole(u) === "technician") return NextResponse.json({ error: "Ask the front desk to book the device in" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const lead = visibleLead(u, typeof body.leadId === "string" ? body.leadId : null);
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const input = cleanJobInput(body, u, true);
  if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });
  const job = repairDb.create({ ...input, leadId: lead.id, createdBy: u.id });
  afterChange(null, job, u);
  return NextResponse.json(toView(job, u), { status: 201 });
}
