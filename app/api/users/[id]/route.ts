import { manualLead } from "@/lib/manual-lead";
import { NextRequest, NextResponse } from "next/server";
import { revokeAllFor } from "@/lib/api-tokens";
import { seatLimit } from "@/lib/licence";
import db, { toPublicUser } from "@/lib/db";
import { audit, visibleEntries } from "@/lib/audit";
import { cleanAppList } from "@/lib/apps";
import { cleanAppRoles, cleanProfile } from "@/lib/team";
import { listInvoices } from "@/lib/invoice-db";
import { hashPassword, requireAdmin, validateEmail, validatePassword } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

/** One person: profile, access, and what they've been doing. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const target = db.user.findById(id);
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  const leads = db.stage.findManyWithLeads().flatMap((s) => s.leads).filter((l) => l.assignedTo === id);
  const openTasks = db.task.list({ assigneeId: id, status: "open" }).length;
  let invoices = 0;
  try { invoices = listInvoices({ limit: 1000 }).filter((r) => r.createdBy === id).length; } catch { /* invoicing tables not created yet */ }
  return NextResponse.json({
    user: toPublicUser(target),
    stats: { leads: leads.length, openTasks, invoices },
    activity: visibleEntries(db.auditLog.forUser(id, 30), auth.raw),
  });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const target = db.user.findById(id);
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const body = (await req.json().catch(() => null)) ?? {};
  const signIn = body.email !== undefined || body.password !== undefined || body.resetTotp === true || body.signOut === true;
  if (target.isOwner && target.id !== auth.user.id && signIn) {
    return NextResponse.json({ error: "Only the Owner can change the Owner’s sign-in settings" }, { status: 403 });
  }
  // One admin can't take over another admin's account: only the Owner may change an admin's email, password or 2-step
  if (target.role === "admin" && target.id !== auth.user.id && !auth.raw.isOwner && signIn) {
    return NextResponse.json({ error: "Only the Owner can change another admin’s sign-in settings" }, { status: 403 });
  }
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
  if (patch.active === true && !target.active) {
    const seats = seatLimit();
    if (seats.limit !== null && seats.used >= seats.limit) return NextResponse.json({ error: `Your plan includes ${seats.limit} team members, and all are in use. Deactivate someone first, or ask Marketing with DBS to add more.` }, { status: 403 });
  }
  if (body.password !== undefined) {
    const e = validatePassword(body.password);
    if (e) return NextResponse.json({ error: e }, { status: 400 });
    patch.passwordHash = hashPassword(body.password);
  }
  if (body.apps !== undefined) {
    const apps = body.apps === null ? null : cleanAppList(body.apps);
    if (apps === undefined) return NextResponse.json({ error: "apps must be a list" }, { status: 400 });
    if (apps && apps.length === 0) return NextResponse.json({ error: "Leave at least one app ticked" }, { status: 400 });
    patch.apps = apps;
  }
  if (body.appRoles !== undefined) patch.appRoles = cleanAppRoles(body.appRoles);
  const profile = cleanProfile(body);
  if ("error" in profile) return NextResponse.json({ error: profile.error }, { status: 400 });
  Object.assign(patch, profile.data);
  if (patch.managerId) {
    if (patch.managerId === id) return NextResponse.json({ error: "Someone can't report to themselves" }, { status: 400 });
    if (!db.user.findById(patch.managerId)) return NextResponse.json({ error: "That manager isn't on the team" }, { status: 400 });
  }

  // The Owner stays an active admin: hand over ownership first (Team → person → Access → Transfer ownership)
  if (target.isOwner && ((patch.role && patch.role !== "admin") || patch.active === false)) {
    return NextResponse.json({ error: "The Owner always stays an active admin" }, { status: 400 });
  }
  if (body.resetTotp === true) { db.user.setTotp(id, null, false); audit(auth.user.id, "user.reset_2fa", target.email); }

  // Never leave the business without an active admin
  const losesAdmin =
    target.role === "admin" && target.active &&
    ((patch.role && patch.role !== "admin") || patch.active === false);
  if (losesAdmin && db.user.countActiveAdmins() <= 1) {
    return NextResponse.json({ error: "You can't remove the last active admin" }, { status: 400 });
  }

  // Role change, deactivation, password reset, 2-step reset or "sign out everywhere" ends their sessions
  patch.bumpSession = body.resetTotp === true || body.signOut === true || !!(patch.role || patch.active === false || patch.passwordHash);
  const updated = db.user.update(id, patch)!;
  if (patch.bumpSession) revokeAllFor(id); // their personal tokens and connected AI assistants stop working too
  // Optionally hand the member's leads to someone else (or unassign them) when they leave
  const moved = body.reassignTo !== undefined && (patch.active === false) ? manualLead.reassignAll(auth.user.id, id, body.reassignTo ? String(body.reassignTo) : null) : 0;
  const changed = Object.keys(patch).filter((k) => k !== "bumpSession").map((k) => (k === "passwordHash" ? "password reset" : k === "appRoles" ? `appRoles=${JSON.stringify(patch.appRoles)}` : k + "=" + String((patch as Record<string, unknown>)[k])));
  if (body.signOut === true) changed.push("signed out everywhere");
  audit(auth.user.id, "user.update", `${target.email}: ${changed.join(", ")}${moved ? `; ${moved} leads reassigned` : ""}`);
  return NextResponse.json(toPublicUser(updated));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (id === auth.user.id) return NextResponse.json({ error: "You can't delete your own account" }, { status: 400 });
  const target = db.user.findById(id);
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (target.isOwner) return NextResponse.json({ error: "The Owner account can't be deleted" }, { status: 400 });
  if (target.role === "admin" && target.active && db.user.countActiveAdmins() <= 1) {
    return NextResponse.json({ error: "You can't delete the last active admin" }, { status: 400 });
  }
  const reassignTo = req.nextUrl.searchParams.get("reassignTo");
  const moved = reassignTo !== null ? manualLead.reassignAll(auth.user.id, id, reassignTo || null) : manualLead.reassignAll(auth.user.id, id, null);
  db.user.delete(id);
  audit(auth.user.id, "user.delete", `${target.email}${moved ? `; ${moved} leads ${reassignTo ? "reassigned" : "unassigned"}` : ""}`);
  return NextResponse.json({ ok: true });
}
