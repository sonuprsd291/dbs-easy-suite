import { NextRequest, NextResponse } from "next/server";
import { campaigns, lists, mailboxes } from "@/lib/email-db";
import { bad, requireEmail } from "@/lib/email-api";

export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const boxes = Object.fromEntries(mailboxes.all().map((m) => [m.id, m.address]));
  const names = Object.fromEntries(lists.all().map((l) => [l.id, l.name]));
  return NextResponse.json({ campaigns: campaigns.all().map((c) => ({ ...c, body: undefined, from: c.mailboxId ? boxes[c.mailboxId] ?? null : null, lists: c.listIds.map((id) => names[id]).filter(Boolean), stats: campaigns.stats(c.id) })) });
}
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { name?: string; subject?: string; body?: string; mailboxId?: string; listIds?: string[] };
  const name = (b.name ?? "").trim().slice(0, 120);
  if (!name) return bad("Give the campaign a name");
  const c = campaigns.save({ name, subject: (b.subject ?? "").trim().slice(0, 250), body: (b.body ?? "").slice(0, 200_000), mailboxId: b.mailboxId && mailboxes.get(b.mailboxId) ? b.mailboxId : mailboxes.all()[0]?.id ?? null, listIds: (b.listIds ?? []).filter((id) => lists.get(id)) }, g.user.id);
  return NextResponse.json({ campaign: c }, { status: 201 });
}
