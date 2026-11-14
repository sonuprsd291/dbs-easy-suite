import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { audit } from "@/lib/audit";
import { cleanAppList } from "@/lib/apps";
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
  if (body.apps !== undefined) {
    const apps = body.apps === null ? null : cleanAppList(body.apps);
    if (apps === undefined) return NextResponse.json({ error: "apps must be a list" }, { status: 400 });
    if (apps && apps.length === 0) return NextResponse.json({ error: "Leave at least one app ticked" }, { status: 400 });
    patch.apps = apps;
  }
  if (body.password !== undefined) {
    const e = validatePassword(body.password);
    if (e) return NextResponse.json({ error: e }, { status: 400 });
    patch.passwordHash = hashPassword(body.password);
  }

  if (body.resetTotp === true) { db.user.setTotp(id, null, false); audit(auth.user.id, "user.reset_2fa", target.email); patch.bumpSession = true; }

  // Never leave the CRM without an active admin
  const losesAdmin =
    target.role === "admin" && target.active &&
    ((patch.role && patch.role !== "admin") || patch.active === false);
  if (losesAdmin && db.user.countActiveAdmins() <= 1) {
    return NextResponse.json({ error: "You can't remove the last active admin" }, { status: 400 });
  }

  // Role change, deactivation or password reset signs the user out everywhere
  patch.bumpSession = body.resetTotp === true || !!(patch.role || patch.active === false || patch.passwordHash);
  const updated = db.user.update(id, patch)!;
  // Optionally hand the member's leads to someone else (or unassign them) when they leave
  const moved = body.reassignTo !== undefined && (patch.active === false) ? db.lead.reassignAll(id, body.reassignTo ? String(body.reassignTo) : null) : 0;
  audit(auth.user.id, "user.update", `${target.email}: ${Object.keys(patch).filter((k) => k !== "bumpSession").map((k) => (k === "passwordHash" ? "password reset" : k + "=" + String((patch as Record<string, unknown>)[k]))).join(", ")}${moved ? `; ${moved} leads reassigned` : ""}`);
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
  const reassignTo = req.nextUrl.searchParams.get("reassignTo");
  const moved = reassignTo !== null ? db.lead.reassignAll(id, reassignTo || null) : db.lead.reassignAll(id, null);
  db.user.delete(id);
  audit(auth.user.id, "user.delete", `${target.email}${moved ? `; ${moved} leads ${reassignTo ? "reassigned" : "unassigned"}` : ""}`);
  return NextResponse.json({ ok: true });
}
