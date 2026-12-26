import { NextRequest, NextResponse } from "next/server";
import db, { getDb, toPublicUser } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { userHasApp } from "@/lib/apps";
import { mailboxes, messages, threads, whoIs } from "@/lib/email-db";
import { bad, canSeeThread, emailRole, notFound, requireEmail } from "@/lib/email-api";

type Ctx = { params: Promise<{ id: string }> };

/** A conversation with its messages; opening it marks it read (not with ?peek=1). Also what we know about the person (contact, CRM lead). */
export async function GET(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  let t = threads.get((await params).id);
  if (!canSeeThread(g.user, t)) return notFound();
  // People added to the CRM after the mail came in get linked now
  if (!t!.leadId || !t!.contactId) {
    const w = whoIs(t!.peer);
    if ((!t!.leadId && w.leadId) || (!t!.contactId && w.contactId)) { threads.update(t!.id, { leadId: t!.leadId ?? w.leadId, contactId: t!.contactId ?? w.contactId }); }
  }
  const peek = req.nextUrl.searchParams.get("peek") === "1";
  if (t!.unread && !peek) threads.update(t!.id, { unread: 0 });
  t = threads.get(t!.id)!;
  if (!peek) try { db.notification.markGroupRead(g.user.id, `email:${t.id}`); } catch { /* none */ }
  let lead: { id: string; name: string; stage: string | null } | null = null;
  if (t.leadId && enabledModules().includes("crm") && userHasApp(g.user, "crm")) {
    try { lead = getDb().prepare("SELECT l.id, l.name, s.name AS stage FROM Lead l LEFT JOIN Stage s ON s.id = l.stageId WHERE l.id = ?").get(t.leadId) as typeof lead; } catch { /* no CRM */ }
  }
  const contact = t.contactId ? db.contact.findById(t.contactId) : null;
  const m = mailboxes.get(t.mailboxId);
  const others = threads.forPeople([t.peer]).filter((x) => x.id !== t!.id && canSeeThread(g.user, x)).slice(0, 10);
  return NextResponse.json({
    thread: t, messages: messages.ofThread(t.id), mailbox: m ? { id: m.id, name: m.name, address: m.address, signature: m.signature } : null,
    lead, contact: contact ? { id: contact.id, name: contact.name, phone: contact.phone, company: contact.company } : null, others,
  });
}

/** { assignedTo, status, leadId } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const t = threads.get((await params).id);
  if (!canSeeThread(g.user, t)) return notFound();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v: Parameters<typeof threads.update>[1] = {};
  if (b.assignedTo !== undefined) {
    if (b.assignedTo) {
      const u = db.user.findById(String(b.assignedTo));
      if (!u?.active) return bad("Pick someone from the team");
      const box = mailboxes.get(t!.mailboxId);
      if (box?.members && !box.members.includes(u.id) && emailRole(toPublicUser(u)) !== "manager") return bad(`${u.name} doesn't work in this mailbox`);
      v.assignedTo = u.id;
    } else v.assignedTo = null;
  }
  if (b.status !== undefined) v.status = b.status === "closed" ? "closed" : "open";
  if (b.unread !== undefined) v.unread = b.unread ? 1 : 0;
  if (b.leadId !== undefined) v.leadId = typeof b.leadId === "string" && b.leadId ? b.leadId : null;
  threads.update(t!.id, v);
  if (v.assignedTo && v.assignedTo !== g.user.id) {
    const { notify } = await import("@/lib/notifications");
    void notify([v.assignedTo], { kind: "email", title: `${g.user.name} gave you an email`, body: `${t!.peerName || t!.peer}: ${t!.subject}`.slice(0, 160), url: `/email?t=${t!.id}`, group: `email:${t!.id}` });
  }
  return NextResponse.json({ thread: threads.get(t!.id) });
}

/** Managers: remove a conversation from the suite (the mail stays in the mailbox) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const t = threads.get((await params).id);
  if (!t) return notFound();
  threads.remove(t.id);
  return NextResponse.json({ ok: true });
}
