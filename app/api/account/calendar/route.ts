import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getCalendarToken } from "@/lib/calendar";

function link(req: NextRequest, token: string) {
  const base = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/$/, "");
  return `${base}/api/calendar/${token}.ics`;
}

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ url: link(req, getCalendarToken(auth.user.id)) });
}

/** New secret link; the old one stops working. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ url: link(req, getCalendarToken(auth.user.id, true)) });
}
