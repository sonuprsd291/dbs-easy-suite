import { NextRequest, NextResponse } from "next/server";
import { isEmail, suppression } from "@/lib/email-db";
import { bad, requireEmail } from "@/lib/email-api";

/** People who unsubscribed or bounced: never sent marketing or automated email */
export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  return NextResponse.json({ people: suppression.all((req.nextUrl.searchParams.get("q") ?? "").slice(0, 100)) });
}
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { email?: string };
  if (!b.email || !isEmail(b.email)) return bad("Enter an email address");
  suppression.add(b.email, "manual");
  return NextResponse.json({ ok: true });
}
export async function DELETE(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  suppression.remove(req.nextUrl.searchParams.get("email") ?? "");
  return NextResponse.json({ ok: true });
}
