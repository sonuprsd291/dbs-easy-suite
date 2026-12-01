import { validRepeat } from "@/lib/task-repeat";
import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { BILLING_TYPES, PRIORITIES, deleteTemplate, getServices, listTemplates, saveTemplate, type TemplateTask } from "@/lib/projects-db";
import { addStarterTemplates } from "@/lib/projects-agency";
import { requireProjectsUser } from "@/lib/projects-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ templates: listTemplates() });
}

/** Create or edit: { id?, name, billingType (project type), tasks: [{ title, dueInDays?, priority?, repeat?, checklist? }] } */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  // { starter: true } — add the ready-made template for each of your services
  if (b.starter) {
    const added = addStarterTemplates();
    audit(auth.user.id, "projects.template.starter", added.join(", ") || "(none)");
    return NextResponse.json({ added });
  }
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 120) : "";
  if (!name) return NextResponse.json({ error: "Name the template" }, { status: 400 });
  const billingType = BILLING_TYPES.includes(b.billingType) ? b.billingType : "fixed";
  const services = new Set(getServices().map((s) => s.id));
  const tasks: TemplateTask[] = (Array.isArray(b.tasks) ? b.tasks : []).slice(0, 100).map((t: Record<string, unknown>) => ({
    title: typeof t?.title === "string" ? t.title.trim().slice(0, 300) : "",
    priority: PRIORITIES.includes(t?.priority as never) ? (t.priority as TemplateTask["priority"]) : "normal",
    repeat: validRepeat(t?.repeat) ? t.repeat : "none",
    dueInDays: t?.dueInDays === null || t?.dueInDays === "" || t?.dueInDays === undefined ? null : Math.max(0, Math.min(3650, Math.round(Number(t.dueInDays) || 0))),
    checklist: Array.isArray(t?.checklist) ? (t.checklist as unknown[]).map((c) => String(c).trim().slice(0, 300)).filter(Boolean).slice(0, 50) : [],
    service: typeof t?.service === "string" && services.has(t.service) ? t.service : null,
  })).filter((t: TemplateTask) => t.title);
  const saved = saveTemplate({ id: typeof b.id === "string" ? b.id : undefined, name, billingType, tasks });
  if (!saved) return NextResponse.json({ error: "That template no longer exists" }, { status: 404 });
  audit(auth.user.id, "projects.template.save", name);
  return NextResponse.json(saved, { status: b.id ? 200 : 201 });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  deleteTemplate(id);
  audit(auth.user.id, "projects.template.delete", id);
  return NextResponse.json({ ok: true });
}
