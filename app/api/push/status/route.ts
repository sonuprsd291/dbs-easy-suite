import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

/** How many devices are set up for this person, and whether the asking device is one of them. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const endpoint = req.nextUrl.searchParams.get("endpoint");
  const subs = db.pushSubscription.findForUsers([auth.user.id]);
  return NextResponse.json({ devices: subs.length, thisDevice: !!endpoint && subs.some((s) => s.endpoint === endpoint) });
}
