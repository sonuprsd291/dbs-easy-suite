import { NextRequest, NextResponse } from "next/server";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth";
import { collectLogin } from "@/lib/connect";
import { STATE_COOKIE, googleLoginMode, publicOrigin, unsign } from "@/lib/google-login";
import { completeGoogleLogin } from "@/lib/google-login-finish";

/** Back from "Sign in with Google" through the DBS connect service: swap the handoff for the verified email. */
export async function GET(req: NextRequest) {
  const base = publicOrigin(req);
  const fail = (why: string) => {
    const r = NextResponse.redirect(`${base}/login?gerr=${why}`);
    r.cookies.set(STATE_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
    return r;
  };
  if (googleLoginMode() !== "connect") return fail("off");
  const ipKey = `google-ip|${clientIp(req)}`;
  if (isRateLimited(ipKey, 30)) return fail("busy");

  const st = unsign<{ state: string; nonce: string; next: string }>(req.cookies.get(STATE_COOKIE)?.value);
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return fail("cancelled");
  const handoff = sp.get("handoff") || "";
  if (!st || !/^[A-Za-z0-9_-]{16,100}$/.test(handoff)) return fail("expired");

  recordFailure(ipKey);
  const email = await collectLogin(handoff, st.nonce);
  if (!email) return fail("google");
  return completeGoogleLogin(req, email, st.next, fail);
}
