import { NextRequest, NextResponse, connection } from "next/server";
import { canManageBooking, cleanBooking, requireCal } from "@/lib/calendar-api";
import { bookingTypes } from "@/lib/calendar-db";

/** Booking pages: managers see and run all of them; members their own. */
export async function GET(req: NextRequest) {
  await connection();
  const g = requireCal(req);
  if ("error" in g) return g.error;
  return NextResponse.json({ types: bookingTypes.all().filter((t) => canManageBooking(g.user, t) || t.hosts.includes(g.user.id)).map((t) => ({ ...t, canEdit: canManageBooking(g.user, t) })) });
}
export async function POST(req: NextRequest) {
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const c = cleanBooking((await req.json().catch(() => ({}))) as Record<string, unknown>, null, g.user);
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
  return NextResponse.json({ type: bookingTypes.save(c.value, g.user.id) }, { status: 201 });
}
