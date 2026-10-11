import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { hashPassword, requireAdmin, validateEmail, validatePassword } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const target = db.user.findById(id);
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const patch: Parameters<typeof db.user.update>[1] = {};

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) return NextResponse.json({ error: "Name is required" }, { status: 400 });
    patch.name = body.name;
  }
  if (body.email !== undefined) {
    const e = validateEmail(body.email);
    if (e) return NextResponse.json({ error: e }, { status: 400 });
    const other = db.user.findByEmail(body.email);
    if (other && other.id !== id) return NextResponse.json({ error: "Email already in use" }, { status: 409 });
    patch.email = body.email;
  }
  if (body.role !== undefined) {
    if (body.role !== "admin" && body.role !== "user") return NextResponse.json({ error: "Invalid role" }, { status: 400 });
    patch.role = body.role;
  }
  if (body.active !== undefined) patch.active = !!body.active;
  if (body.password !== undefined) {
    const e = validatePassword(body.password);
    if (e) return NextResponse.json({ error: e }, { status: 400 });
    patch.passwordHash = hashPassword(body.password);
  }

  // Never leave the CRM without an active admin
  const losesAdmin =
    target.role === "admin" && target.active &&
    ((patch.role && patch.role !== "admin") || patch.active === false);
  if (losesAdmin && db.user.countActiveAdmins() <= 1) {
    return NextResponse.json({ error: "You can't remove the last active admin" }, { status: 400 });
  }

  // Role change, deactivation or password reset signs the user out everywhere
  patch.bumpSession = !!(patch.role || patch.active === false || patch.passwordHash);
  const updated = db.user.update(id, patch)!;
  return NextResponse.json(toPublicUser(updated));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (id === auth.user.id) return NextResponse.json({ error: "You can't delete your own account" }, { status: 400 });
  const target = db.user.findById(id);
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (target.role === "admin" && target.active && db.user.countActiveAdmins() <= 1) {
    return NextResponse.json({ error: "You can't delete the last active admin" }, { status: 400 });
  }
  db.user.delete(id);
  return NextResponse.json({ ok: true });
}
