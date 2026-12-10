import { NextRequest, NextResponse } from "next/server";
import { enrollments, recipients, suppression } from "@/lib/email-db";
import { getBrand } from "@/lib/config";

/** Unsubscribe. POST = one click (from the email app, or the page's button); GET opens the page. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const r = recipients.byToken((await params).token);
  if (!r) return NextResponse.json({ error: "This link isn't valid any more" }, { status: 404 });
  suppression.add(r.email, "unsubscribed");
  recipients.unsubscribed(r.id);
  enrollments.stopFor(r.email, "unsubscribed");
  return NextResponse.json({ ok: true, email: r.email });
}
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token;
  if (req.nextUrl.searchParams.get("info") !== "1") return NextResponse.redirect(new URL(`/e/u/${token}`, req.url), 302);
  const r = recipients.byToken(token);
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ email: r.email, done: suppression.has(r.email), business: getBrand().name });
}
