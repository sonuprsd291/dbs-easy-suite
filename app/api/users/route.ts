import { enabledModules, seatLimit } from "@/lib/licence";
import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { audit } from "@/lib/audit";
import { cleanAppList } from "@/lib/apps";
import { cleanAppRoles, cleanProfile } from "@/lib/team";
import { hashPassword, requireAdmin, validateEmail, validatePassword } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(db.user.findAll().map(toPublicUser));
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const { name, email, password, role, apps: rawApps } = body;

  if (typeof name !== "string" || !name.trim()) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }
  const err = validateEmail(email) || validatePassword(password);
  if (err) return NextResponse.json({ error: err }, { status: 400 });
  if (role !== "admin" && role !== "user") {
    return NextResponse.json({ error: "Role must be admin or user" }, { status: 400 });
  }
  const seats = seatLimit();
  if (seats.limit !== null && seats.used >= seats.limit) {
    return NextResponse.json({ error: `Your plan includes ${seats.limit} team member${seats.limit === 1 ? "" : "s"}, and all are in use. Deactivate someone, or ask Marketing with DBS to add more.` }, { status: 403 });
  }
  if (db.user.findByEmail(email)) {
    return NextResponse.json({ error: "A user with this email already exists" }, { status: 409 });
  }
  // New members start with the CRM only (or whatever is switched on), unless the admin picked apps
  const enabled = enabledModules();
  let apps = cleanAppList(rawApps);
  if (role === "user" && (!apps || apps.length === 0)) {
    if (Array.isArray(rawApps)) return NextResponse.json({ error: "Pick at least one app for this person" }, { status: 400 });
    apps = enabled.includes("crm") ? ["crm"] : enabled.filter((m) => m !== "core");
  }
  const profile = cleanProfile(body);
  if ("error" in profile) return NextResponse.json({ error: profile.error }, { status: 400 });
  const u = db.user.create({
    name, email, passwordHash: hashPassword(password), role, apps: role === "admin" ? null : apps,
    appRoles: cleanAppRoles(body.appRoles), title: profile.data.title, phone: profile.data.phone, department: profile.data.department,
  });
  audit(auth.user.id, "user.create", `${u.email} (${u.role}${u.role === "user" && apps ? `; apps: ${apps.join(", ")}` : ""})`);
  return NextResponse.json(toPublicUser(u), { status: 201 });
}
