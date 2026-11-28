import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { clientIp, isRateLimited, recordFailure, setSessionCookie } from "@/lib/auth";
import { PENDING_COOKIE, STATE_COOKIE, emailFromCode, googleLoginOn, publicOrigin, sign, unsign } from "@/lib/google-login";

/** Google sends the browser back here. Only people already on the team get in. */
export async function GET(req: NextRequest) {
  const base = publicOrigin(req);
  const fail = (why: string) => {
    const r = NextResponse.redirect(`${base}/login?gerr=${why}`);
    r.cookies.set(STATE_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
    return r;
  };
  if (!googleLoginOn()) return fail("off");
  const ipKey = `google-ip|${clientIp(req)}`;
  if (isRateLimited(ipKey, 30)) return fail("busy");

  const st = unsign<{ state: string; nonce: string; next: string }>(req.cookies.get(STATE_COOKIE)?.value);
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return fail("cancelled");
  const code = sp.get("code");
  if (!st || !code || sp.get("state") !== st.state) return fail("expired");

  recordFailure(ipKey);
  const email = await emailFromCode(req, code, st.nonce);
  if (!email) return fail("google");
  const u = db.user.findByEmail(email);
  if (!u) return fail("nouser");
  if (!u.active) return fail("inactive");

  // Two-step sign-in still applies: ask for the authenticator code on the login page
  if (u.totpEnabled) {
    if (!u.totpSecret) return fail("reset2fa");
    const r = NextResponse.redirect(`${base}/login?twostep=google`);
    r.cookies.set(STATE_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
    r.cookies.set(PENDING_COOKIE, sign({ uid: u.id, ver: u.sessionVersion, next: st.next }, 300), {
      httpOnly: true, sameSite: "strict", secure: base.startsWith("https:"), path: "/api/auth/google", maxAge: 300,
    });
    return r;
  }

  db.user.touchLogin(u.id);
  audit(u.id, "auth.google", email);
  const r = NextResponse.redirect(`${base}${st.next}`);
  r.cookies.set(STATE_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
  setSessionCookie(r, req, u);
  return r;
}
