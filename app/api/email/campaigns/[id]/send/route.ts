import { NextRequest, NextResponse } from "next/server";
import { campaigns, mailboxes, newToken } from "@/lib/email-db";
import { audienceOf, bad, notFound, queueCampaign, requireEmail } from "@/lib/email-api";
import { renderFor, sendFrom } from "@/lib/email-send";
import { audit } from "@/lib/audit";
import { addresses } from "@/lib/email-out";

/** { action: "test", to } | { action: "send" } | { action: "schedule", at } | { action: "pause" } | { action: "resume" } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const c = campaigns.get((await params).id);
  if (!c) return notFound();
  const b = (await req.json().catch(() => ({}))) as { action?: string; to?: string; at?: string };
  const m = c.mailboxId ? mailboxes.get(c.mailboxId) : null;
  const ready = () => {
    if (!m) return "Pick a mailbox to send from";
    if (!c.subject.trim()) return "Add a subject";
    if (!c.body.replace(/<[^>]+>/g, "").trim()) return "Write the email";
    if (!c.listIds.length && !c.segmentIds.length) return "Pick who gets it (a list or a segment)";
    // A segment can fill up before a scheduled send, so only sending now needs someone in it
    if ((b.action === "send" || !c.segmentIds.length) && !audienceOf(c).some((p) => !p.blocked)) return "Nobody would get it: the lists and segments you picked are empty";
    return null;
  };
  switch (b.action) {
    case "test": {
      const to = addresses(b.to);
      if (!to?.length) return bad("Enter the email address for the test");
      if (!m) return bad("Pick a mailbox to send from");
      const fake = { id: "test", token: newToken() } as Parameters<typeof renderFor>[3];
      const out = renderFor(c.body, c.subject, { email: to[0], name: g.user.name, company: "" }, fake);
      try { await sendFrom(m, { to: to.join(", "), subject: `[Test] ${out.subject}`, html: out.html }); } catch (e) { return bad(e instanceof Error ? e.message : "Couldn't send"); }
      return NextResponse.json({ ok: true });
    }
    case "send": {
      if (c.status !== "draft" && c.status !== "scheduled") return bad("This campaign has already started");
      const why = ready(); if (why) return bad(why);
      const n = queueCampaign(c.id);
      campaigns.setStatus(c.id, "sending", { scheduledAt: null });
      audit(g.user.id, "email.campaign.send", `${c.name} → ${n}`);
      return NextResponse.json({ ok: true, queued: n, campaign: campaigns.get(c.id) });
    }
    case "schedule": {
      if (c.status !== "draft" && c.status !== "scheduled") return bad("This campaign has already started");
      const why = ready(); if (why) return bad(why);
      const at = b.at && !isNaN(Date.parse(b.at)) ? new Date(b.at) : null;
      if (!at || at.getTime() < Date.now() + 60_000) return bad("Pick a time in the future");
      campaigns.setStatus(c.id, "scheduled", { scheduledAt: at.toISOString() });
      return NextResponse.json({ ok: true, campaign: campaigns.get(c.id) });
    }
    case "pause":
      if (c.status === "scheduled") campaigns.setStatus(c.id, "draft", { scheduledAt: null });
      else if (c.status === "sending") campaigns.setStatus(c.id, "paused");
      else return bad("Only a scheduled or sending campaign can be paused");
      return NextResponse.json({ ok: true, campaign: campaigns.get(c.id) });
    case "resume":
      if (c.status !== "paused") return bad("It isn't paused");
      if (!m) return bad("Pick a mailbox to send from");
      campaigns.setStatus(c.id, "sending");
      campaigns.setNote(c.id, null);
      return NextResponse.json({ ok: true, campaign: campaigns.get(c.id) });
  }
  return bad("Unknown action");
}
