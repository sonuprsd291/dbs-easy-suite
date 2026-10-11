import { NextRequest, NextResponse, connection } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { ensureBootstrapAdmin, hashPassword, setSessionCookie, validateEmail, validatePassword } from "@/lib/auth";

/** First-run only: creates the first admin when no users exist. */
export async function GET() {
  await connection(); // read the DB on every request, never prerender
  ensureBootstrapAdmin();
  return NextResponse.json({ needsSetup: db.user.count() === 0 });
}

export async function POST(req: NextRequest) {
  const { name, email, password } = await req.json().catch(() => ({}));
  if (typeof name !== "string" || !name.trim()) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }
  const err = validateEmail(email) || validatePassword(password);
  if (err) return NextResponse.json({ error: err }, { status: 400 });

  // Sync check + insert (better-sqlite3 is synchronous, so no race window)
  ensureBootstrapAdmin();
  if (db.user.count() > 0) {
    return NextResponse.json({ error: "Setup already completed. Please sign in." }, { status: 409 });
  }
  const u = db.user.create({ name, email, passwordHash: hashPassword(password), role: "admin" });
  db.user.touchLogin(u.id);
  const res = NextResponse.json({ user: toPublicUser(u) }, { status: 201 });
  setSessionCookie(res, req, u);
  return res;
}
