import { NextRequest, NextResponse } from "next/server";
import { notify } from "@/lib/notifications";
import { isGuest, requireCal } from "@/lib/calendar-api";
import { events, type Response } from "@/lib/calendar-db";

const WORD: Record<Exclude<Response, "pending">, string> = { yes: "is coming", no: "can't make it", maybe: "might come" };

/** Answer an invite: yes, no or maybe. The owner hears about it. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const e = events.get((await params).id);
  if (!e || !isGuest(e, g.user.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { response } = (await req.json().catch(() => ({}))) as { response?: string };
  if (response !== "yes" && response !== "no" && response !== "maybe") return NextResponse.json({ error: "Answer yes, no or maybe" }, { status: 400 });
  events.respond(e.id, g.user.id, response);
  void notify([e.ownerId], { kind: "calendar", title: `${g.user.name} ${WORD[response]}`, body: e.title, url: `/calendar?event=${e.id}` }, g.user.id);
  return NextResponse.json({ ok: true });
}
