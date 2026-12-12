import { NextRequest, NextResponse, connection } from "next/server";
import { clientIp } from "@/lib/auth";
import { publicRateLimited } from "@/lib/inbound";
import { getBrand } from "@/lib/config";
import { notify } from "@/lib/notifications";
import db from "@/lib/db";
import { calOn, emailGuest, whenText } from "@/lib/calendar-api";
import { events } from "@/lib/calendar-db";

/** A customer's own booking, behind its secret link: see it, or cancel it. */
type Ctx = { params: Promise<{ token: string }> };
const find = async (params: Ctx["params"]) => (calOn() ? events.byToken((await params).token) : null);

export async function GET(_req: NextRequest, { params }: Ctx) {
  await connection();
  const e = await find(params);
  if (!e) return NextResponse.json({ error: "We couldn't find this booking" }, { status: 404 });
  const brand = getBrand();
  return NextResponse.json({
    brand: { name: brand.name, color: brand.color },
    booking: { title: e.title, start: e.startAt, end: e.endAt, allDay: e.allDay, location: e.location, link: e.status === "confirmed" ? e.link : null, status: e.status, name: e.guestName, past: Date.parse(e.endAt) < Date.now() },
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  if (publicRateLimited(`bookx:${clientIp(req)}`, 10)) return NextResponse.json({ error: "Too many tries. Please wait a few minutes." }, { status: 429 });
  const e = await find(params);
  if (!e) return NextResponse.json({ error: "We couldn't find this booking" }, { status: 404 });
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  if (action !== "cancel") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  if (e.status === "cancelled") return NextResponse.json({ ok: true });
  if (Date.parse(e.startAt) < Date.now()) return NextResponse.json({ error: "This meeting has already started" }, { status: 400 });
  const ev = events.update(e.id, { status: "cancelled" })!;
  if (ev.leadId) db.leadNote.add(ev.leadId, null, `${ev.guestName ?? "The customer"} cancelled “${ev.title}” (${whenText(ev)})`, "system");
  void notify([ev.ownerId, ...ev.attendees.map((a) => a.userId)], { kind: "calendar", title: `Booking cancelled: ${ev.guestName ?? ev.title}`, body: whenText(ev), url: "/calendar" });
  void emailGuest(ev, "cancelled");
  return NextResponse.json({ ok: true });
}
