import { NextRequest, NextResponse } from "next/server";
import { recipients } from "@/lib/email-db";
import { checkClick } from "@/lib/email-send";

/** Tracked link: counts the click, then goes on. Only links we signed (no open redirect). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token;
  const u = req.nextUrl.searchParams.get("u") ?? "", s = req.nextUrl.searchParams.get("s") ?? "";
  if (!/^https?:\/\//i.test(u) || !checkClick(token, u, s)) return new NextResponse("This link isn't valid.", { status: 400 });
  try { const r = recipients.byToken(token); if (r) recipients.clicked(r.id); } catch { /* still go */ }
  return NextResponse.redirect(u, 302);
}
