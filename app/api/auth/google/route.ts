import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { STATE_COOKIE, authUrl, googleLoginOn, publicOrigin, sign } from "@/lib/google-login";

/** Start "Sign in with Google": remember where to go back to, then send the browser to Google. */
export async function GET(req: NextRequest) {
  if (!googleLoginOn()) return NextResponse.redirect(`${publicOrigin(req)}/login?gerr=off`);
  const n = req.nextUrl.searchParams.get("next") || "/";
  const next = n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n.slice(0, 500) : "/";
  const state = crypto.randomBytes(18).toString("base64url");
  const nonce = crypto.randomBytes(18).toString("base64url");
  const res = NextResponse.redirect(authUrl(req, state, nonce));
  res.cookies.set(STATE_COOKIE, sign({ state, nonce, next }, 600), {
    httpOnly: true, sameSite: "lax", secure: publicOrigin(req).startsWith("https:"), path: "/api/auth/google", maxAge: 600,
  });
  return res;
}
