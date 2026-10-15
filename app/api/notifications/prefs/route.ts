import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { isMailConfigured } from "@/lib/mailer";
import { getEmailPrefs, setEmailPref } from "@/lib/notify";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ ...getEmailPrefs(auth.user.id), configured: isMailConfigured(), email: auth.user.email });
}

export async function PUT(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  for (const ev of ["lead", "message"] as const) {
    if (typeof body[ev] === "boolean") setEmailPref(auth.user.id, ev, body[ev]);
  }
  return NextResponse.json({ ...getEmailPrefs(auth.user.id), configured: isMailConfigured(), email: auth.user.email });
}
