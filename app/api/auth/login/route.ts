import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  burnPasswordCheck, clearFailures, clientIp, ensureBootstrapAdmin, isRateLimited,
  recordFailure, setSessionCookie, verifyPassword,
} from "@/lib/auth";
import { toPublicUser } from "@/lib/db";

export async function POST(req: NextRequest) {
  ensureBootstrapAdmin();
  const { email, password } = await req.json().catch(() => ({}));
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }

  const key = `${clientIp(req)}|${email.trim().toLowerCase()}`;
  if (isRateLimited(key)) {
    return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }

  const u = db.user.findByEmail(email);
  const ok = u ? verifyPassword(password, u.passwordHash) : (burnPasswordCheck(password), false);
  if (!u || !ok) {
    recordFailure(key);
    return NextResponse.json({ error: "Incorrect email or password" }, { status: 401 });
  }
  if (!u.active) {
    return NextResponse.json({ error: "This account has been deactivated. Contact your admin." }, { status: 403 });
  }

  clearFailures(key);
  db.user.touchLogin(u.id);
  const res = NextResponse.json({ user: toPublicUser(u) });
  setSessionCookie(res, req, u);
  return res;
}
