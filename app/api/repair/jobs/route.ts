import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { visibleLead } from "@/lib/access";
import { repairDb } from "@/lib/packs/repair/db";
import { canSeeJob, repairRole, technicians } from "@/lib/packs/repair/access";
import { afterChange, cleanJobInput, toView } from "@/lib/packs/repair/service";
import { repairSettings } from "@/lib/packs/repair/settings";
import { openStatuses as openOf, deviceName } from "@/lib/packs/repair/shared";
import db from "@/lib/db";

const PAGE = 500;

/**
 * Repair jobs this person may see. ?leadId= one lead's devices; ?status=open|all|<status>; ?tech=<id>|me|none; ?q= search.
 * Filtering and search run over every job (not just the newest), then the first 500 are returned with `total`,
 * and `counts` per status for the tabs (before the status filter).
 */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const u = auth.user, sp = req.nextUrl.searchParams;
  const leadId = sp.get("leadId") ?? undefined;
  if (leadId && repairRole(u) !== "technician" && !visibleLead(u, leadId)) return NextResponse.json({ jobs: [], total: 0, counts: {} });
  const st = sp.get("status") ?? (leadId ? "all" : "open");
  const techQ = sp.get("tech") === "me" ? u.id : sp.get("tech") || undefined;
  const role = repairRole(u);
  const statuses = repairSettings().statuses, open = new Set(openOf(statuses));
  const seen = new Map<string, boolean>();
  let jobs = repairDb.list({ leadId, technicianId: role === "technician" ? u.id : techQ && techQ !== "none" ? techQ : undefined, limit: 100_000 })
    .filter((j) => canSeeJob(u, j, seen));
  if (techQ === "none") jobs = jobs.filter((j) => !j.technicianId);
  // Search: job, item and the customer's name, phone and company (each customer looked up once)
  const q = (sp.get("q") ?? "").trim().toLowerCase();
  if (q) {
    const leads = new Map<string, { name: string; phone: string | null; company: string | null } | null>();
    const lead = (id: string) => { if (!leads.has(id)) leads.set(id, db.lead.findById(id) ?? null); return leads.get(id); };
    jobs = jobs.filter((j) => { const c = lead(j.leadId); return [j.code, deviceName(j), j.serial, j.issue, c?.name, c?.phone, c?.company].some((x) => x?.toLowerCase().includes(q)); });
  }
  const counts: Record<string, number> = { open: 0, all: jobs.length };
  for (const j of jobs) { counts[j.status] = (counts[j.status] ?? 0) + 1; if (open.has(j.status)) counts.open++; }
  const picked = st === "all" ? jobs : st === "open" ? jobs.filter((j) => open.has(j.status)) : jobs.filter((j) => j.status === st);
  return NextResponse.json({ jobs: picked.slice(0, PAGE).map((j) => toView(j, u)), total: picked.length, counts, role, technicians: role === "technician" ? [] : technicians(auth.user) });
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
