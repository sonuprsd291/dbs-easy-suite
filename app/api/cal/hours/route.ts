import { NextRequest, NextResponse, connection } from "next/server";
import { calPeople, requireCal } from "@/lib/calendar-api";
import { hoursOf, setHours } from "@/lib/calendar-db";
import { cleanHours } from "@/lib/calendar-time";

/** Working hours: booking pages only offer times inside them. Your own, or anyone's for managers (?userId=). */
function who(req: NextRequest, g: { user: { id: string }; role: string }) {
  const id = req.nextUrl.searchParams.get("userId") || g.user.id;
  if (id !== g.user.id && (g.role !== "manager" || !calPeople().some((p) => p.id === id))) return null;
  return id;
}
export async function GET(req: NextRequest) {
  await connection();
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const id = who(req, g);
  if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ userId: id, hours: hoursOf(id) });
}
export async function PUT(req: NextRequest) {
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const id = who(req, g);
  if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const h = cleanHours(((await req.json().catch(() => ({}))) as { hours?: unknown }).hours);
  if (!h) return NextResponse.json({ error: "Check the hours: each day's end has to be after its start" }, { status: 400 });
  setHours(id, h);
  return NextResponse.json({ userId: id, hours: h });
}
