import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { sendMail } from "@/lib/mailer";
import { getBrand } from "@/lib/config";

/** Sends a test email to the signed-in user so they can confirm alerts will arrive. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    const brand = getBrand().name;
    await sendMail({
      to: auth.user.email,
      subject: `${brand}: test email`,
      text: `This is a test from ${brand}. Email alerts will reach ${auth.user.email}.`,
    });
    return NextResponse.json({ ok: true, to: auth.user.email });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Could not send the email" }, { status: 502 });
  }
}
