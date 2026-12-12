import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { calPeople, cleanEvent, emailGuest, overlays, requireCal, shapeOcc, tellTeam, whenText, type Item } from "@/lib/calendar-api";
import { events, occurrencesOf } from "@/lib/calendar-db";
import { addDays, daysBetween, isDate } from "@/lib/calendar-time";

/**
 * Calendar items between two IST days. `people` = whose calendars (default: mine); other people's events show
 * as Busy unless you may see them. `layers` = dates from the other apps, on your own calendar only.
 */
export async function GET(req: NextRequest) {
  await connection();
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const p = req.nextUrl.searchParams;
  const from = p.get("from") ?? "", to = p.get("to") ?? "";
  if (!isDate(from) || !isDate(to) || to < from || daysBetween(from, to) > 62) return NextResponse.json({ error: "Pick a range of up to two months" }, { status: 400 });
  const known = new Set(calPeople().map((x) => x.id));
  const people = (p.get("people") || g.user.id).split(",").filter((id) => known.has(id)).slice(0, 30);
  if (!people.length) people.push(g.user.id);
  const items: Item[] = [];
  const seen = new Set<string>();
  for (const e of events.inRange(people, from, to)) {
    for (const o of occurrencesOf(e, from, to)) {
      const it = shapeOcc(g.user, e, o);
      if (seen.has(it.id)) continue;
      seen.add(it.id); items.push(it);
    }
  }
  const layers = new Set((p.get("layers") ?? "").split(",").filter(Boolean));
  if (layers.size && people.includes(g.user.id)) items.push(...await overlays(g.user, from, to, layers));
  return NextResponse.json({ from, to, people, items });
}

export async function POST(req: NextRequest) {
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const c = cleanEvent(b, null);
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
  // Members put events on their own calendar; managers can put them on anyone's
  const ownerId = c.value.ownerId && g.role === "manager" ? c.value.ownerId : g.user.id;
  const v = c.value as typeof c.value & { title: string; startAt: string; endAt: string };
  if (v.repeat && v.repeat !== "none" && !v.repeatUntil) v.repeatUntil = addDays(v.startAt.slice(0, 10), 730);
  const ev = events.create({ ...v, ownerId }, c.attendees ?? [], g.user.id, { guestToken: !!v.guestEmail });
  tellTeam(ev, "invite", g.user, [...(ownerId !== g.user.id ? [ownerId] : []), ...ev.attendees.map((a) => a.userId)]);
  if (ev.leadId) db.leadNote.add(ev.leadId, g.user.id, `Meeting set: ${ev.title} · ${whenText(ev)}`, "system");
  if (b.emailGuest && ev.guestEmail) void emailGuest(ev, "invite");
  return NextResponse.json({ event: ev }, { status: 201 });
}
