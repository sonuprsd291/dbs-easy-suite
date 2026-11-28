import { NextRequest, NextResponse } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clearFailures, isRateLimited, recordFailure, setSessionCookie } from "@/lib/auth";
import { PENDING_COOKIE, unsign } from "@/lib/google-login";
import { verifyTotp } from "@/lib/totp";

/** Second step after Google: the authenticator code. */
export async function POST(req: NextRequest) {
  const p = unsign<{ uid: string; ver: number; next: string }>(req.cookies.get(PENDING_COOKIE)?.value);
  if (!p) return NextResponse.json({ error: "That took too long. Sign in with Google again." }, { status: 401 });
  const key = `google-2fa|${p.uid}`;
  if (isRateLimited(key)) return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  const { code } = (await req.json().catch(() => null)) ?? {};
  const u = db.user.findById(p.uid);
  if (!u || !u.active || u.sessionVersion !== p.ver || !u.totpEnabled || !u.totpSecret) {
    return NextResponse.json({ error: "Sign in with Google again." }, { status: 401 });
  }
  if (typeof code !== "string" || !verifyTotp(u.id, u.totpSecret, code)) {
    recordFailure(key);
    return NextResponse.json({ error: "That code is wrong or expired" }, { status: 401 });
  }
  clearFailures(key);
  db.user.touchLogin(u.id);
  audit(u.id, "auth.google", u.email);
  const res = NextResponse.json({ user: toPublicUser(u), next: p.next });
  res.cookies.set(PENDING_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
  setSessionCookie(res, req, u);
  return res;
}
