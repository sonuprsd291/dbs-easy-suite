import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { hashPassword, requireUser, setSessionCookie, validatePassword, verifyPassword } from "@/lib/auth";
import { revokeAllFor } from "@/lib/api-tokens";

/** Change own password. Signs out every other device. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { currentPassword, newPassword } = await req.json().catch(() => ({}));

  if (typeof currentPassword !== "string" || !verifyPassword(currentPassword, auth.raw.passwordHash)) {
    return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
  }
  const err = validatePassword(newPassword);
  if (err) return NextResponse.json({ error: err }, { status: 400 });

  const updated = db.user.update(auth.user.id, { passwordHash: hashPassword(newPassword), bumpSession: true })!;
  revokeAllFor(auth.user.id); // personal tokens and connected AI assistants sign out too
  const res = NextResponse.json({ ok: true });
  setSessionCookie(res, req, updated); // keep this device signed in
  return res;
}
