import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { setSessionCookie } from "@/lib/auth";
import { PENDING_COOKIE, STATE_COOKIE, publicOrigin, sign } from "@/lib/google-login";

/** A verified Google email came back (own Google client or the DBS connect service). Only people already on the team get in. */
export function completeGoogleLogin(req: NextRequest, email: string, next: string, fail: (why: string) => NextResponse): NextResponse {
  const base = publicOrigin(req);
  const u = db.user.findByEmail(email);
  if (!u) return fail("nouser");
  if (!u.active) return fail("inactive");

  // Two-step sign-in still applies: ask for the authenticator code on the login page
  if (u.totpEnabled) {
    if (!u.totpSecret) return fail("reset2fa");
    const r = NextResponse.redirect(`${base}/login?twostep=google`);
    r.cookies.set(STATE_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
    r.cookies.set(PENDING_COOKIE, sign({ uid: u.id, ver: u.sessionVersion, next }, 300), {
      httpOnly: true, sameSite: "strict", secure: base.startsWith("https:"), path: "/api/auth/google", maxAge: 300,
    });
    return r;
  }

  db.user.touchLogin(u.id);
  audit(u.id, "auth.google", email);
  const r = NextResponse.redirect(`${base}${next}`);
  r.cookies.set(STATE_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
  setSessionCookie(r, req, u);
  return r;
}
