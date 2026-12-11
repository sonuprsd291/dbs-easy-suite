import { NextRequest, NextResponse } from "next/server";
import { templates } from "@/lib/email-db";
import { bad, notFound, requireEmail } from "@/lib/email-api";

type Ctx = { params: Promise<{ id: string }> };
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const t = templates.get((await params).id);
  if (!t) return notFound();
  const b = (await req.json().catch(() => ({}))) as { name?: string; subject?: string; body?: string };
  const name = (b.name ?? t.name).trim().slice(0, 100);
  if (!name) return bad("Give the template a name");
  return NextResponse.json({ template: templates.save({ id: t.id, name, subject: (b.subject ?? t.subject).trim().slice(0, 250), body: (b.body ?? t.body).slice(0, 200_000) }) });
}
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  templates.remove((await params).id);
  return NextResponse.json({ ok: true });
}
