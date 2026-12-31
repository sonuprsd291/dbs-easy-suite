import { NextRequest, NextResponse, connection } from "next/server";
import { clientIp } from "@/lib/auth";
import { publicRateLimited } from "@/lib/inbound";
import { getBrand } from "@/lib/config";
import { notify } from "@/lib/notifications";
import db from "@/lib/db";
import { bookingSlots, calOn, emailGuest, movableOn, reschedule, whenText } from "@/lib/calendar-api";
import { events } from "@/lib/calendar-db";
import { addDays, daysBetween, isDate, todayIst } from "@/lib/calendar-time";

/** A customer's own booking, behind its secret link: see it, move it to another free time, or cancel it. */
type Ctx = { params: Promise<{ token: string }> };
const find = async (params: Ctx["params"]) => (calOn() ? events.byToken((await params).token) : null);

/** The booking; with `?days=14[&from=date]` also the times it could move to */
export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const e = await find(params);
  if (!e) return NextResponse.json({ error: "We couldn't find this booking" }, { status: 404 });
  const t = movableOn(e), wanted = Number(req.nextUrl.searchParams.get("days")) || 0;
  let move: { today: string; last: string; from: string; days: { date: string; slots: string[] }[] } | null = null;
  if (t && wanted > 0) {
    const today = todayIst(), last = addDays(today, t.maxDays), asked = req.nextUrl.searchParams.get("from");
    const from = isDate(asked) && asked > today ? asked : today;
    const slots = from > last ? [] : await bookingSlots(t, from, Math.min(wanted, 42, daysBetween(from, last) + 1), Date.now(), e.id);
    move = { today, last, from, days: slots.map((d) => ({ date: d.date, slots: d.slots.map((s) => s.at).filter((at) => at !== e.startAt) })) };
  }
  const brand = getBrand();
  return NextResponse.json({
    brand: { name: brand.name, color: brand.color },
    booking: { title: e.title, start: e.startAt, end: e.endAt, allDay: e.allDay, location: e.location, link: e.status === "confirmed" ? e.link : null, status: e.status, name: e.guestName, past: Date.parse(e.endAt) < Date.now(), movable: !!t },
    move,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  if (publicRateLimited(`bookx:${clientIp(req)}`, 10)) return NextResponse.json({ error: "Too many tries. Please wait a few minutes." }, { status: 429 });
  const e = await find(params);
  if (!e) return NextResponse.json({ error: "We couldn't find this booking" }, { status: 404 });
  const { action, at } = (await req.json().catch(() => ({}))) as { action?: string; at?: string };
  if (action === "reschedule") {
    const r = await reschedule(e.id, String(at ?? ""));
    return "error" in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ ok: true, start: r.event.startAt, end: r.event.endAt });
  }
  if (action !== "cancel") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  if (e.status === "cancelled") return NextResponse.json({ ok: true });
  if (Date.parse(e.startAt) < Date.now()) return NextResponse.json({ error: "This meeting has already started" }, { status: 400 });
  const ev = events.update(e.id, { status: "cancelled" })!;
  if (ev.leadId) db.leadNote.add(ev.leadId, null, `${ev.guestName ?? "The customer"} cancelled “${ev.title}” (${whenText(ev)})`, "system");
  void notify([ev.ownerId, ...ev.attendees.map((a) => a.userId)], { kind: "calendar", title: `Booking cancelled: ${ev.guestName ?? ev.title}`, body: whenText(ev), url: "/calendar" });
  void emailGuest(ev, "cancelled");
  return NextResponse.json({ ok: true });
}
