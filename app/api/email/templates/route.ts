import { NextRequest, NextResponse } from "next/server";
import { templates } from "@/lib/email-db";
import { bad, requireEmail } from "@/lib/email-api";

export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  return NextResponse.json({ templates: templates.all() });
}
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { name?: string; subject?: string; body?: string };
  const name = (b.name ?? "").trim().slice(0, 100), subject = (b.subject ?? "").trim().slice(0, 250), body = (b.body ?? "").slice(0, 200_000);
  if (!name) return bad("Give the template a name");
  return NextResponse.json({ template: templates.save({ name, subject, body }) }, { status: 201 });
}
