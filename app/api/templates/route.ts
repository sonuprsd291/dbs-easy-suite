import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(db.template.list());
}

/** Admin: create or update ({ id?, name, channel, subject?, body }). */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
  const body = typeof b.body === "string" ? b.body.trim().slice(0, 4000) : "";
  if (!name || !body) return NextResponse.json({ error: "Name and message are required" }, { status: 400 });
  const channel = ["any", "whatsapp", "email"].includes(b.channel) ? b.channel : "any";
  const t = db.template.save({ id: typeof b.id === "string" ? b.id : undefined, name, channel, subject: typeof b.subject === "string" ? b.subject.slice(0, 200) : null, body });
  audit(auth.user.id, "template.save", name);
  return NextResponse.json(t, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const id = req.nextUrl.searchParams.get("id");
  if (id) { db.template.remove(id); audit(auth.user.id, "template.delete", id); }
  return NextResponse.json({ ok: true });
}
