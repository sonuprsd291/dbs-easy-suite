import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hashPassword, requireAdmin, validateEmail, validatePassword } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(db.user.findAll().map(toPublicUser));
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { name, email, password, role } = await req.json().catch(() => ({}));

  if (typeof name !== "string" || !name.trim()) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }
  const err = validateEmail(email) || validatePassword(password);
  if (err) return NextResponse.json({ error: err }, { status: 400 });
  if (role !== "admin" && role !== "user") {
    return NextResponse.json({ error: "Role must be admin or user" }, { status: 400 });
  }
  if (db.user.findByEmail(email)) {
    return NextResponse.json({ error: "A user with this email already exists" }, { status: 409 });
  }
  const u = db.user.create({ name, email, passwordHash: hashPassword(password), role });
  audit(auth.user.id, "user.create", `${u.email} (${u.role})`);
  return NextResponse.json(toPublicUser(u), { status: 201 });
}
