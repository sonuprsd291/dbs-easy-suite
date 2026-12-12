import { NextRequest, NextResponse } from "next/server";
import { canManageBooking, cleanBooking, requireCal } from "@/lib/calendar-api";
import { bookingTypes } from "@/lib/calendar-db";

type Ctx = { params: Promise<{ id: string }> };
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const cur = bookingTypes.get((await params).id);
  if (!cur || !canManageBooking(g.user, cur)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const c = cleanBooking((await req.json().catch(() => ({}))) as Record<string, unknown>, cur, g.user);
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
  return NextResponse.json({ type: bookingTypes.save(c.value, g.user.id, cur.id) });
}
/** Removes the page; meetings already booked stay on the calendar. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const cur = bookingTypes.get((await params).id);
  if (!cur || !canManageBooking(g.user, cur)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  bookingTypes.remove(cur.id);
  return NextResponse.json({ ok: true });
}
