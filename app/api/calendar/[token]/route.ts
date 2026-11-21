import { enabledModules } from "@/lib/licence";
import { NextRequest, NextResponse } from "next/server";
import { buildFeed, userForCalendarToken } from "@/lib/calendar";
import { getBrand } from "@/lib/config";

type Ctx = { params: Promise<{ token: string }> };

/** Public (the secret link is the credential): lets Google/Apple/Outlook calendars subscribe to a person's tasks. */
export async function GET(req: NextRequest, { params }: Ctx) {
  if (!enabledModules().includes("crm")) return new NextResponse("Not found", { status: 404 });
  const { token } = await params;
  const user = userForCalendarToken(token.replace(/\.ics$/, ""));
  if (!user) return new NextResponse("Not found", { status: 404 });
  const base = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/$/, "");
  return new NextResponse(buildFeed(user.id, getBrand().name, base), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300", "Content-Disposition": 'inline; filename="tasks.ics"' },
  });
}
