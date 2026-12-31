import { NextRequest, NextResponse, connection } from "next/server";
import { canEdit, cleanEvent, emailGuest, involved, requireCal, setOutcome, shapeEvent, tellTeam, whenText } from "@/lib/calendar-api";
import { events } from "@/lib/calendar-db";
import { addDays } from "@/lib/calendar-time";
import db from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const e = events.get((await params).id);
  const shown = e && shapeEvent(g.user, e);
  if (!shown) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ event: shown, manage: e.guestToken && e.ownerId === g.user.id ? `/b/x/${e.guestToken}` : null });
}

/** Change an event (the whole series when it repeats). A new time asks guests again and tells them. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const cur = events.get((await params).id);
  if (!cur || !involved(cur, g.user.id) && !canEdit(g.user, cur)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canEdit(g.user, cur)) return NextResponse.json({ error: "Only the person who made it can change this" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.outcome !== undefined) {
    const o = b.outcome === "attended" || b.outcome === "no_show" ? b.outcome : null;
    const r = setOutcome(cur, o, g.user);
    return "error" in r ? NextResponse.json({ error: r.error }, { status: 400 }) : NextResponse.json({ event: shapeEvent(g.user, r.event) });
  }
  const c = cleanEvent(b, cur);
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
  if (c.value.ownerId && g.role !== "manager") delete c.value.ownerId;
  if (c.value.repeat && c.value.repeat !== "none" && !c.value.repeatUntil && !cur.repeatUntil) c.value.repeatUntil = addDays((c.value.startAt ?? cur.startAt).slice(0, 10), 730);
  const ev = events.update(cur.id, c.value, c.attendees)!;
  const before = new Set([cur.ownerId, ...cur.attendees.map((a) => a.userId)]);
  const added = [ev.ownerId, ...ev.attendees.map((a) => a.userId)].filter((id) => !before.has(id));
  if (added.length) tellTeam(ev, "invite", g.user, added);
  const moved = ev.startAt !== cur.startAt || ev.endAt !== cur.endAt;
  if (moved) {
    tellTeam(ev, "moved", g.user, [ev.ownerId, ...ev.attendees.map((a) => a.userId)].filter((id) => before.has(id)));
    if (ev.leadId) db.leadNote.add(ev.leadId, g.user.id, `Meeting moved: ${ev.title} · ${whenText(ev)}`, "system");
    if (ev.guestEmail && (b.emailGuest || ev.bookingTypeId)) void emailGuest(ev, "moved");
  } else if (b.emailGuest && ev.guestEmail) void emailGuest(ev, "invite");
  return NextResponse.json({ event: shapeEvent(g.user, ev) });
}

/**
 * Delete. `?occ=<key>` skips one time of a repeating event. Meetings with a customer (a booking or a lead)
 * are kept as cancelled for their history; the customer is told by email.
 */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const cur = events.get((await params).id);
  if (!cur || !canEdit(g.user, cur)) return NextResponse.json({ error: "Only the person who made it can delete this" }, { status: cur ? 403 : 404 });
  const occ = req.nextUrl.searchParams.get("occ");
  if (occ && cur.repeat !== "none") {
    events.update(cur.id, { exdates: [...new Set([...cur.exdates, occ])] });
    return NextResponse.json({ ok: true });
  }
  tellTeam(cur, "cancelled", g.user);
  if (cur.bookingTypeId || cur.leadId) {
    const ev = events.update(cur.id, { status: "cancelled" })!;
    if (ev.leadId) db.leadNote.add(ev.leadId, g.user.id, `Meeting cancelled: ${ev.title} · ${whenText(ev)}`, "system");
    void emailGuest(ev, "cancelled");
  } else {
    if (cur.guestEmail) void emailGuest({ ...cur, status: "cancelled" }, "cancelled");
    events.remove(cur.id);
  }
  return NextResponse.json({ ok: true });
}
