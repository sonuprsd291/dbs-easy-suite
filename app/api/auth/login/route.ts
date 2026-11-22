import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  burnPasswordCheck, clearFailures, clientIp, ensureBootstrapAdmin, isRateLimited,
  recordFailure, setSessionCookie, verifyPassword,
} from "@/lib/auth";
import { toPublicUser } from "@/lib/db";
import { verifyTotp } from "@/lib/totp";

export async function POST(req: NextRequest) {
  ensureBootstrapAdmin();
  const { email, password, code } = (await req.json().catch(() => null)) ?? {};
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || email.length > 254 || !password || password.length > 200) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }

  // Two limits: per IP+email, and per email alone (so rotating IPs doesn't help a guesser)
  const mail = email.trim().toLowerCase();
  const ip = clientIp(req);
  const key = `${ip}|${mail}`;
  const ipKey = `login-ip|${ip}`;
  const mailKey = `email|${mail}`;
  if (isRateLimited(key) || isRateLimited(mailKey, 20) || isRateLimited(ipKey, 100)) {
    return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }

  recordFailure(ipKey); // Cap expensive password checks even across rotating email addresses.
  const u = db.user.findByEmail(email);
  const ok = u ? verifyPassword(password, u.passwordHash) : (burnPasswordCheck(password), false);
  if (!u || !ok) {
    recordFailure(key); recordFailure(mailKey);
    return NextResponse.json({ error: "Incorrect email or password" }, { status: 401 });
  }
  if (!u.active) {
    return NextResponse.json({ error: "This account has been deactivated. Contact your admin." }, { status: 403 });
  }

  // Two-step sign-in: password was right, now ask for the authenticator code
  if (u.totpEnabled) {
    if (!u.totpSecret) return NextResponse.json({ error: "Two-step sign-in needs an administrator reset" }, { status: 403 });
    if (typeof code !== "string" || !code.trim()) return NextResponse.json({ needsCode: true });
    if (!verifyTotp(u.id, u.totpSecret, code)) {
      recordFailure(key); recordFailure(mailKey);
      return NextResponse.json({ needsCode: true, error: "That code is wrong or expired" }, { status: 401 });
    }
  }

  clearFailures(key); clearFailures(mailKey);
  db.user.touchLogin(u.id);
  const res = NextResponse.json({ user: toPublicUser(u) });
  setSessionCookie(res, req, u);
  return res;
}
