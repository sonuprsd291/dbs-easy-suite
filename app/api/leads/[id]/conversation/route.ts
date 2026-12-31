import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { visibleLead } from "@/lib/access";
import db from "@/lib/db";
import { leadMessages } from "@/lib/lead-insights";

/** GET → the lead's chat messages (WhatsApp and other channels), oldest first, with who sent each and when. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const names = new Map(db.user.findAll().map((u) => [u.id, u.name]));
  const limit = Math.min(1000, Math.max(10, Number(req.nextUrl.searchParams.get("limit")) || 300));
  const msgs = leadMessages(id).slice(-limit).map((m) => ({
    at: m.createdAt, channel: m.channel, direction: m.direction, type: m.type, text: m.body || (m.transcript ? `(voice note) ${m.transcript}` : ""),
    by: m.direction === "inbound" ? "customer" : m.sentBy === "auto" ? "auto-reply" : m.sentBy === "broadcast" ? "broadcast" : m.sentBy === "sequence" ? "automated message" : m.sentBy ? names.get(m.sentBy) ?? "team" : "team",
    status: (m as unknown as { status?: string }).status ?? undefined, error: m.error ?? undefined,
  }));
  return NextResponse.json({ messages: msgs });
}
