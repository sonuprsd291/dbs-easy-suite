import { NextRequest, NextResponse } from "next/server";
import { lists } from "@/lib/email-db";
import { bad, notFound, requireEmail } from "@/lib/email-api";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const l = lists.get((await params).id);
  if (!l) return notFound();
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  return NextResponse.json({ list: l, members: lists.members(l.id, q, 500) });
}
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const l = lists.get((await params).id);
  if (!l) return notFound();
  const b = (await req.json().catch(() => ({}))) as { name?: string; description?: string };
  const name = (b.name ?? l.name).trim().slice(0, 100);
  if (!name) return bad("Give the list a name");
  lists.update(l.id, name, b.description === undefined ? l.description : b.description.trim().slice(0, 300) || null);
  return NextResponse.json({ list: lists.get(l.id) });
}
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const l = lists.get((await params).id);
  if (!l) return notFound();
  lists.remove(l.id);
  return NextResponse.json({ ok: true });
}
