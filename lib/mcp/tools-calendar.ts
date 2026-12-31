/** MCP tools: Calendar. Changes that would email a customer are left to the app, where the person sees it happen. */
import * as eventsRoute from "@/app/api/cal/events/route";
import * as eventRoute from "@/app/api/cal/events/[id]/route";
import * as rsvpRoute from "@/app/api/cal/events/[id]/rsvp/route";
import * as bookingRoute from "@/app/api/cal/booking/route";
import * as metaRoute from "@/app/api/cal/meta/route";
import { S, ToolError, addDays, must, num, pick, str, today, userId, type Args, type Ctx, type Row, type Tool } from "./kit";

type Person = { id: string; name: string };
const meta = async (ctx: Ctx) => must(await ctx.call(metaRoute.GET, "/api/cal/meta")) as { role: string; people: Person[]; layers: { id: string }[] };
const eventUrl = (ctx: Ctx, id: unknown) => `${ctx.origin}/calendar?event=${id}`;
const eventOut = (ctx: Ctx, e: Row) => ({
  ...pick(e, ["id", "title", "description", "location", "link", "startAt", "endAt", "allDay", "repeat", "repeatUntil", "remindMins", "ownerName", "guestName", "guestEmail", "guestPhone", "guestNotes", "guestAnswers", "outcome", "contactId", "contactName", "leadId", "status", "private"]),
  attendees: (Array.isArray(e.attendees) ? e.attendees as Row[] : []).map((x) => pick(x, ["userId", "name", "response"])), url: eventUrl(ctx, e.id),
});
const EVENT_FIELDS = {
  end: S.str("End, same form as start. Default: 30 minutes after the start (or the same day)"), all_day: S.bool("All-day event"), description: S.str("Notes"), location: S.str("Where"),
  link: S.str("Meeting link (https://…)"), attendees: S.list({ type: "string" }, "Teammates to invite, by name or id. Replaces the current list"),
  repeat: S.str("How often it repeats", { enum: ["none", "daily", "weekdays", "weekly", "monthly", "yearly"] }), repeat_until: S.str("Last day, YYYY-MM-DD"),
  remind_minutes: S.int("Reminder before it starts", { enum: [0, 5, 10, 15, 30, 60, 120, 1440] }), private: S.bool("Hide the details from managers"),
};
const START = "Start: ISO date-time with offset, e.g. 2026-12-01T10:00:00+05:30, or YYYY-MM-DD for an all-day event";
async function eventBody(ctx: Ctx, a: Args) {
  const b: Row = {};
  for (const [from, to] of [["title", "title"], ["start", "startAt"], ["end", "endAt"], ["description", "description"], ["location", "location"], ["link", "link"], ["repeat", "repeat"], ["repeat_until", "repeatUntil"], ["lead_id", "leadId"], ["contact_id", "contactId"]]) if (a[from] !== undefined) b[to] = str(a[from]);
  if (a.all_day !== undefined) b.allDay = !!a.all_day;
  if (a.private !== undefined) b.private = !!a.private;
  if (a.remind_minutes !== undefined) b.remindMins = num(a.remind_minutes);
  if (Array.isArray(a.attendees)) { const { people } = await meta(ctx); b.attendees = a.attendees.map((x) => userId(ctx, people, str(x))).filter(Boolean); }
  return b;
}
const load = async (ctx: Ctx, id: string) => (must(await ctx.call(eventRoute.GET, `/api/cal/events/${id}`, { params: { id } })) as { event: Row }).event;

export const CALENDAR_TOOLS: Tool[] = [
  {
    name: "list_calendar", title: "Calendar", app: "calendar", readOnly: true,
    description: "What's on the calendar between two days (up to two months): events and meetings, plus dates from the person's other apps (follow-ups, task deadlines, holidays, leave, invoice due dates). Other people's events may show only as Busy, which is enough to find a free time.",
    input: S.obj({ from: S.str("First day YYYY-MM-DD (default today)"), to: S.str("Last day YYYY-MM-DD (default a week later)"), people: S.list({ type: "string" }, "Whose calendars, by name or id (default: mine)"), other_apps: S.bool("Include dates from other apps (default true)") }),
    run: async (ctx, a) => {
      const from = str(a.from) || today(), to = str(a.to) || addDays(from, 7), m = await meta(ctx);
      const people = Array.isArray(a.people) && a.people.length ? a.people.map((x) => userId(ctx, m.people, str(x))).filter(Boolean).join(",") : undefined;
      const r = must(await ctx.call(eventsRoute.GET, "/api/cal/events", { query: { from, to, people, layers: a.other_apps === false ? undefined : m.layers.map((l) => l.id).join(",") } })) as { items: Row[] };
      const who = new Map(m.people.map((p) => [p.id, p.name]));
      return { from, to, items: r.items.sort((x, y) => String(x.start).localeCompare(String(y.start))).slice(0, 500).map((i) => ({
        ...pick(i, ["eventId", "kind", "title", "sub", "start", "end", "allDay", "location", "link", "guest", "response"]), people: (i.people as string[]).map((p) => who.get(p) ?? p), ...(i.href ? { url: ctx.origin + i.href } : {}) })) };
    },
  },
  {
    name: "get_event", title: "Get an event", app: "calendar", readOnly: true,
    description: "One calendar event with its guests, their answers and the linked customer.",
    input: S.obj({ event_id: S.str("The event's id (eventId in list_calendar)") }, ["event_id"]),
    run: async (ctx, a) => eventOut(ctx, await load(ctx, str(a.event_id))),
  },
  {
    name: "create_event", title: "Create an event", app: "calendar", readOnly: false,
    description: "Put an event or meeting on the person's calendar and invite teammates (they're notified in the app). Link a lead or contact when it's with a customer; the customer isn't emailed.",
    input: S.obj({ title: S.str("What it is"), start: S.str(START), ...EVENT_FIELDS, lead_id: S.str("The CRM lead it's with"), contact_id: S.str("The contact it's with") }, ["title", "start"]),
    run: async (ctx, a) => {
      const body = await eventBody(ctx, a), start = str(a.start);
      if (body.allDay === undefined) body.allDay = /^\d{4}-\d{2}-\d{2}$/.test(start);
      if (!body.endAt) { const t = Date.parse(start); body.endAt = body.allDay || !Number.isFinite(t) ? start : new Date(t + 30 * 60000).toISOString(); }
      const r = must(await ctx.call(eventsRoute.POST, "/api/cal/events", { method: "POST", body })) as { event: Row };
      return { created: true, ...eventOut(ctx, r.event) };
    },
  },
  {
    name: "update_event", title: "Update an event", app: "calendar", readOnly: false,
    description: "Change an event (the whole series when it repeats). Moving it keeps its length unless a new end is given; invited teammates are told. A customer's booking can't be moved here because that emails them: use the app.",
    input: S.obj({ event_id: S.str("The event's id"), title: S.str("New title"), start: S.str(START), ...EVENT_FIELDS }, ["event_id"]),
    run: async (ctx, a) => {
      const id = str(a.event_id), body = await eventBody(ctx, a);
      if (!Object.keys(body).length) throw new ToolError("Nothing to change");
      const cur = await load(ctx, id);
      const moves = body.startAt !== undefined || body.endAt !== undefined || body.allDay !== undefined;
      if (moves && cur.bookingTypeId && cur.guestEmail) throw new ToolError(`Moving this booking emails the customer, so do it in the app: ${eventUrl(ctx, id)}`);
      if (body.startAt !== undefined && body.endAt === undefined) {
        const t = Date.parse(String(body.startAt)), len = Date.parse(String(cur.endAt)) - Date.parse(String(cur.startAt));
        if (Number.isFinite(t) && (body.allDay ?? cur.allDay) === cur.allDay) { const end = new Date(t + len).toISOString(); body.endAt = cur.allDay ? end.slice(0, 10) : end; }
      }
      const r = must(await ctx.call(eventRoute.PATCH, `/api/cal/events/${id}`, { method: "PATCH", params: { id }, body })) as { event: Row };
      return { updated: true, changed: Object.keys(body), ...eventOut(ctx, r.event) };
    },
  },
  {
    name: "cancel_event", title: "Cancel an event", app: "calendar", readOnly: false, destructive: true,
    description: "Delete an event (the whole series when it repeats); invited teammates are told. Meetings that would email a customer have to be cancelled in the app.",
    input: S.obj({ event_id: S.str("The event's id") }, ["event_id"]),
    run: async (ctx, a) => {
      const id = str(a.event_id), cur = await load(ctx, id);
      if (cur.guestEmail) throw new ToolError(`Cancelling this emails the customer, so do it in the app: ${eventUrl(ctx, id)}`);
      must(await ctx.call(eventRoute.DELETE, `/api/cal/events/${id}`, { method: "DELETE", params: { id } }));
      return { cancelled: true, id, title: cur.title };
    },
  },
  {
    name: "answer_invite", title: "Answer an invite", app: "calendar", readOnly: false,
    description: "Say whether the person is coming to a meeting a teammate invited them to.",
    input: S.obj({ event_id: S.str("The event's id"), response: S.str("The answer", { enum: ["yes", "no", "maybe"] }) }, ["event_id", "response"]),
    run: async (ctx, a) => {
      const id = str(a.event_id);
      must(await ctx.call(rsvpRoute.POST, `/api/cal/events/${id}/rsvp`, { method: "POST", params: { id }, body: { response: str(a.response) } }));
      return { answered: str(a.response), id };
    },
  },
  {
    name: "list_booking_pages", title: "Booking pages", app: "calendar", readOnly: true,
    description: "Pages where customers pick a meeting time themselves, with their public links to share.",
    input: S.obj({}),
    run: async (ctx) => {
      const [r, m] = await Promise.all([ctx.call(bookingRoute.GET, "/api/cal/booking").then(must) as Promise<{ types: Row[] }>, meta(ctx)]);
      return r.types.map((t) => ({ ...pick(t, ["id", "name", "description", "active", "duration", "location"]), hosts: ((t.hosts ?? []) as string[]).map((h) => m.people.find((p) => p.id === h)?.name ?? h), link: `${ctx.origin}/b/${t.slug}` }));
    },
  },
];
