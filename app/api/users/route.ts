import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { audit } from "@/lib/audit";
import { cleanAppList } from "@/lib/apps";
import { parseEnabled } from "@/lib/modules";
import { hashPassword, requireAdmin, validateEmail, validatePassword } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(db.user.findAll().map(toPublicUser));
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { name, email, password, role, apps: rawApps } = await req.json().catch(() => ({}));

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
  // New users start with the CRM only (or whatever is switched on), unless the admin picked apps
  const enabled = parseEnabled(db.settings.get("modules.enabled"));
  let apps = cleanAppList(rawApps);
  if (role === "user" && (!apps || apps.length === 0)) {
    if (Array.isArray(rawApps)) return NextResponse.json({ error: "Pick at least one app for this person" }, { status: 400 });
    apps = enabled.includes("crm") ? ["crm"] : enabled.filter((m) => m !== "core");
  }
  const u = db.user.create({ name, email, passwordHash: hashPassword(password), role, apps: role === "admin" ? null : apps });
  audit(auth.user.id, "user.create", `${u.email} (${u.role}${u.role === "user" && apps ? `; apps: ${apps.join(", ")}` : ""})`);
  return NextResponse.json(toPublicUser(u), { status: 201 });
}
