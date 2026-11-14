import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { BILLING_TYPES, PRIORITIES, deleteTemplate, listTemplates, saveTemplate, type TemplateTask } from "@/lib/projects-db";
import { requireProjectsUser } from "@/lib/projects-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const money = auth.user.role === "admin";
  return NextResponse.json({ templates: listTemplates().map((t) => (money ? t : { ...t, amount: null })) });
}

/** Create or edit: { id?, name, billingType, amount (paise), tasks: [{ title, dueInDays?, priority?, repeat?, checklist? }] } */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 120) : "";
  if (!name) return NextResponse.json({ error: "Name the template" }, { status: 400 });
  const billingType = BILLING_TYPES.includes(b.billingType) ? b.billingType : "none";
  const amount = Math.max(0, Math.round(Number(b.amount) || 0));
  const tasks: TemplateTask[] = (Array.isArray(b.tasks) ? b.tasks : []).slice(0, 100).map((t: Record<string, unknown>) => ({
    title: typeof t?.title === "string" ? t.title.trim().slice(0, 300) : "",
    priority: PRIORITIES.includes(t?.priority as never) ? (t.priority as TemplateTask["priority"]) : "normal",
    repeat: ["weekly", "monthly"].includes(String(t?.repeat)) ? (t.repeat as TemplateTask["repeat"]) : "none",
    dueInDays: t?.dueInDays === null || t?.dueInDays === "" || t?.dueInDays === undefined ? null : Math.max(0, Math.min(3650, Math.round(Number(t.dueInDays) || 0))),
    checklist: Array.isArray(t?.checklist) ? (t.checklist as unknown[]).map((c) => String(c).trim().slice(0, 300)).filter(Boolean).slice(0, 50) : [],
  })).filter((t: TemplateTask) => t.title);
  const saved = saveTemplate({ id: typeof b.id === "string" ? b.id : undefined, name, billingType, amount, tasks });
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
