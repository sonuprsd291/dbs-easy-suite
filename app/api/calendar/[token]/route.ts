import { enabledModules } from "@/lib/licence";
import { baseFor } from "@/lib/app-url";
import { NextRequest, NextResponse } from "next/server";
import { buildFeed, userForCalendarToken } from "@/lib/calendar";
import { getBrand } from "@/lib/config";

type Ctx = { params: Promise<{ token: string }> };

/** Public (the secret link is the credential): lets Google/Apple/Outlook calendars subscribe to a person's tasks. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const mods = enabledModules();
  if (!mods.includes("crm") && !mods.includes("calendar")) return new NextResponse("Not found", { status: 404 });
  const { token } = await params;
  const user = userForCalendarToken(token.replace(/\.ics$/, ""));
  if (!user) return new NextResponse("Not found", { status: 404 });
  const base = baseFor(req);
  return new NextResponse(await buildFeed(user.id, getBrand().name, base, { tasks: mods.includes("crm"), events: mods.includes("calendar") }), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300", "Content-Disposition": 'inline; filename="calendar.ics"' },
  });
}
