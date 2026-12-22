import { NextRequest, NextResponse } from "next/server";
import { mailboxes, messages, threads } from "@/lib/email-db";
import { bad, canSeeThread, notFound, requireEmail } from "@/lib/email-api";
import { addresses, bodyFrom, filesFrom, sendInThread } from "@/lib/email-out";

/** Reply (form data: text or html, cc, to?, files) or a private note (note=1, text) */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const t = threads.get((await params).id);
  if (!canSeeThread(g.user, t)) return notFound();
  const form = await req.formData().catch(() => null);
  if (!form) return bad("Nothing to send");
  const text = String(form.get("text") ?? "").trim().slice(0, 50_000);
  if (form.get("note") === "1") {
    if (!text) return bad("Write the note");
    const msg = messages.add(t!, { messageId: null, inReplyTo: null, refs: null, direction: "outbound", fromAddr: "", fromName: g.user.name, toAddr: null, cc: null, subject: null, text, html: null, uid: null, sentBy: g.user.id, status: "note", error: null, kind: "note", createdAt: new Date().toISOString() });
    return NextResponse.json({ message: msg });
  }
  const body = bodyFrom(form);
  const files = await filesFrom(form);
  if ("error" in files) return bad(files.error);
  if (!body.text && !body.html && !files.files.length) return bad("Write your reply");
  const to = addresses(form.get("to") || t!.peer), cc = addresses(form.get("cc"));
  if (!to?.length) return bad("Check the To address");
  if (!cc) return bad("Check the Cc addresses");
  const m = mailboxes.get(t!.mailboxId);
  if (!m) return bad("This mailbox isn't connected any more");
  const subject = /^re:/i.test(t!.subject) ? t!.subject : `Re: ${t!.subject}`;
  const msg = await sendInThread(m, t!, { to, cc, subject, text: body.text, html: body.html, files: files.files, by: g.user.id, reply: true });
  // Replying takes it: an unassigned conversation becomes the replier's
  if (!t!.assignedTo && msg.status === "sent") threads.update(t!.id, { assignedTo: g.user.id });
  if (msg.status !== "sent") return NextResponse.json({ error: msg.error, message: msg }, { status: 502 });
  return NextResponse.json({ message: msg });
}
