import { NextRequest, NextResponse } from "next/server";
import { campaigns, lists, mailboxes } from "@/lib/email-db";
import { bad, cleanAb, notFound, requireEmail } from "@/lib/email-api";
import { segments } from "@/lib/marketing/segments";
import { emailResults, visibleResults } from "@/lib/email-results";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const c = campaigns.get((await params).id);
  if (!c) return notFound();
  const filter = req.nextUrl.searchParams.get("show") ?? "all";
  return NextResponse.json({ campaign: c, stats: campaigns.stats(c.id), variants: c.ab && c.startedAt ? campaigns.variantStats(c.id) : null, resendName: c.resendOf ? campaigns.get(c.resendOf)?.name ?? null : null, results: visibleResults(g.user, emailResults().get(`campaign:${c.id}`)), recipients: c.status === "draft" || c.status === "scheduled" ? [] : campaigns.recipients(c.id, filter, 300) });
}
/** Saves a draft or scheduled campaign (sent ones can't change) */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const c = campaigns.get((await params).id);
  if (!c) return notFound();
  if (c.status !== "draft" && c.status !== "scheduled") return bad("This campaign has started; make a copy to change it");
  const b = (await req.json().catch(() => ({}))) as { name?: string; subject?: string; body?: string; mailboxId?: string | null; listIds?: string[]; segmentIds?: string[]; ab?: unknown; resendOf?: null };
  const name = (b.name ?? c.name).trim().slice(0, 120);
  if (!name) return bad("Give the campaign a name");
  if (b.mailboxId && !mailboxes.get(b.mailboxId)) return bad("Pick a mailbox to send from");
  const saved = campaigns.save({ ...c, name, subject: (b.subject ?? c.subject).trim().slice(0, 250), body: (b.body ?? c.body).slice(0, 200_000),
    mailboxId: b.mailboxId === undefined ? c.mailboxId : b.mailboxId, listIds: (b.listIds ?? c.listIds).filter((id) => lists.get(id)), segmentIds: (b.segmentIds ?? c.segmentIds).filter((id) => segments.get(id)),
    ab: b.ab === undefined ? c.ab : cleanAb(b.ab), resendOf: b.resendOf === null ? null : c.resendOf }, g.user.id);
  return NextResponse.json({ campaign: saved });
}
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const c = campaigns.get((await params).id);
  if (!c) return notFound();
  if (c.status === "sending") return bad("Pause it first");
  campaigns.remove(c.id);
  return NextResponse.json({ ok: true });
}
/** Copy: a fresh draft with the same content */
export async function POST(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const c = campaigns.get((await params).id);
  if (!c) return notFound();
  const copy = campaigns.save({ name: `${c.name} (copy)`, subject: c.subject, body: c.body, mailboxId: c.mailboxId, listIds: c.listIds, segmentIds: c.segmentIds, ab: c.ab, resendOf: c.resendOf }, g.user.id);
  return NextResponse.json({ campaign: copy }, { status: 201 });
}
