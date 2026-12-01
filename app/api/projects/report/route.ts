import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { getInvoiceAssets, sellerFor } from "@/lib/invoice-db";
import { defaultBranchId } from "@/lib/branches";
import { getServices, seesAllProjects, type Project } from "@/lib/projects-db";
import { bad, canManageProject, notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";
import { buildReport, clientProjects, isMonth, lastMonth, reportClients, saveNote, scopeKey, type ReportScope } from "@/lib/projects-report";
import { saveResults } from "@/lib/projects-agency";
import type { PublicUser } from "@/lib/db";

/** The report's scope from ?project= or ?client= (a Contact id), with the projects in it, if this person may see it. */
function resolve(user: PublicUser, q: URLSearchParams): { scope: ReportScope; projects: Project[]; title: string; client: string | null; canEdit: boolean } | null {
  const pid = q.get("project"), cid = q.get("client");
  if (pid) {
    const p = visibleProject(user, pid);
    if (!p) return null;
    const c = p.contactId ? db.contact.findById(p.contactId) : null;
    return { scope: { kind: "project", id: p.id }, projects: [p], title: p.name, client: c ? c.company || c.name : p.clientName, canEdit: canManageProject(user, p) };
  }
  if (cid) {
    // Allowed when this person can see at least one of the client's projects (as the client picker lists them)
    const c = db.contact.findById(cid);
    const projects = c ? clientProjects(user, cid) : [];
    if (!c || !projects.length) return null;
    return { scope: { kind: "client", id: cid }, projects, title: c.company || c.name, client: c.company || c.name, canEdit: seesAllProjects(user) || projects.some((p) => canManageProject(user, p)) };
  }
  return null;
}

/** ?project=ID or ?client=CONTACT_ID, &month=yyyy-mm (default last month). ?clients=1 lists clients that have projects. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const q = req.nextUrl.searchParams;
  if (q.get("clients")) return NextResponse.json({ clients: reportClients(auth.user), month: lastMonth() });
  const month = isMonth(q.get("month")) ? q.get("month")! : lastMonth();
  const r = resolve(auth.user, q);
  if (!r) return notFound();
  const s = sellerFor(defaultBranchId());
  return NextResponse.json({
    scope: r.scope, title: r.title, client: r.client, canEdit: r.canEdit,
    report: buildReport(r.scope, month, r.projects),
    business: { name: s.name, address: s.address, phone: s.phone, email: s.email, logo: getInvoiceAssets().logo },
  }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Save the month's note and/or one service's results: { month, note?, service?, results?: [{label, value}] } with ?project= or ?client=. Project lead or a manager. */
export async function PUT(req: NextRequest) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const r = resolve(auth.user, req.nextUrl.searchParams);
  if (!r) return notFound();
  if (!r.canEdit) return bad("Only the project lead or a manager can write the report note", 403);
  const b = await req.json().catch(() => ({}));
  if (!isMonth(b.month)) return bad("Pick a month");
  if (b.note === undefined && b.results === undefined) return bad("Nothing to save");
  if (b.note !== undefined) {
    if (typeof b.note !== "string") return bad("Note must be text");
    saveNote(r.scope, b.month, b.note.slice(0, 5000), auth.user.id);
  }
  if (b.results !== undefined) {
    if (!getServices().some((s) => s.id === b.service)) return bad("Pick one of your services");
    if (!Array.isArray(b.results)) return bad("Results must be a list");
    saveResults(scopeKey(r.scope), b.month, b.service, b.results, auth.user.id);
  }
  return NextResponse.json({ ok: true });
}
