import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin, verifyPassword } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Only the Owner can hand ownership to someone else ({ password }): they confirm with their own password.
 * The new Owner becomes an admin with every app; the old Owner stays an admin.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const me = db.user.findById(auth.user.id);
  if (!me?.isOwner) return NextResponse.json({ error: "Only the Owner can hand over ownership" }, { status: 403 });
  const target = db.user.findById((await params).id);
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (target.id === me.id) return NextResponse.json({ error: "You're already the Owner" }, { status: 400 });
  if (!target.active) return NextResponse.json({ error: "Reactivate this person before making them the Owner" }, { status: 400 });
  const b = (await req.json().catch(() => ({}))) as { password?: unknown };
  if (typeof b.password !== "string" || !verifyPassword(b.password, me.passwordHash)) return NextResponse.json({ error: "That password isn't right" }, { status: 400 });
  db.user.transferOwnership(me.id, target.id);
  audit(me.id, "team.owner_transferred", `${me.name} → ${target.name}`);
  return NextResponse.json({ ok: true });
}
