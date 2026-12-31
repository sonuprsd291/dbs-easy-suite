import { NextRequest, NextResponse, connection } from "next/server";
import { canEdit, requireCal, seesDetails } from "@/lib/calendar-api";
import { bookingTypes, events, type CalEvent } from "@/lib/calendar-db";

const LIMIT = 100;
/** Meetings customers booked themselves: managers see the team's, members their own. `?when=upcoming|past|cancelled` */
export async function GET(req: NextRequest) {
  await connection();
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const asked = req.nextUrl.searchParams.get("when");
  const when = asked === "past" || asked === "cancelled" ? asked : "upcoming";
  const people = g.role === "manager" ? null : [g.user.id];
  const mine = (w: typeof when, n: number) => events.bookings(people, w, n).filter((e) => seesDetails(g.user, e));
  const types = new Map(bookingTypes.all().map((t) => [t.id, t]));
  const shape = (e: CalEvent) => {
    const t = types.get(e.bookingTypeId!);
    return {
      id: e.id, start: e.startAt, end: e.endAt, name: e.guestName ?? e.contactName ?? e.title, phone: e.guestPhone, page: t?.name ?? "Deleted page", color: e.color, host: e.ownerName, mine: e.ownerId === g.user.id,
      outcome: e.outcome, editable: canEdit(g.user, e), started: Date.parse(e.startAt) <= Date.now(), rebook: t?.active ? `/b/${t.slug}` : null,
    };
  };
  const rows = mine(when, LIMIT);
  // How many of the last 30 days' marked meetings were no-shows
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const recent = when === "past" ? mine("past", 1000).filter((e) => e.startAt >= since) : [];
  return NextResponse.json({
    items: rows.map(shape), more: rows.length === LIMIT,
    last30: { attended: recent.filter((e) => e.outcome === "attended").length, noShow: recent.filter((e) => e.outcome === "no_show").length, unmarked: recent.filter((e) => !e.outcome).length },
  });
}
